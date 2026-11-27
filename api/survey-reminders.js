import { DateTime } from 'luxon';

import { MAX_DAYS_BEFORE, normalizeEmailSettings } from '../src/features/survey/emailTemplates.js';
import { isCronAuthorized } from './_lib/cron.js';
import { log, redact } from './_lib/log.js';
import { getSupabaseAdmin } from './_lib/supabaseAdmin.js';
import { SURVEY_TIMEZONE, selectDueReminders, sendTemplate, templateVars } from './_lib/surveyEmail.js';

export const config = { maxDuration: 60 };

const CHUNK = 200;
const SEND_CONCURRENCY = 4;
// Zapas czasu na odpowiedz przed limitem funkcji; reszta przypomnien pojdzie w nastepnym uruchomieniu.
const TIME_BUDGET_MS = 45_000;

const hhmm = (time) => String(time ?? '').slice(0, 5);

function chunks(list, size = CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function selectIn(db, table, columns, column, values) {
  const rows = [];
  for (const part of chunks(values)) {
    const { data, error } = await db.from(table).select(columns).in(column, part);
    if (error) throw error;
    rows.push(...data);
  }
  return rows;
}

/** Zapisy na terminy od dzis do MAX_DAYS_BEFORE dni naprzod, z ankieta i wyslanymi przypomnieniami. */
async function loadUpcoming(db, now) {
  const today = now.setZone(SURVEY_TIMEZONE).toISODate();
  const horizon = now.setZone(SURVEY_TIMEZONE).plus({ days: MAX_DAYS_BEFORE }).toISODate();

  const { data: slots, error } = await db
    .from('survey_slots')
    .select('id, survey_id, slot_date, start_time, end_time')
    .gte('slot_date', today)
    .lte('slot_date', horizon);
  if (error) throw error;
  if (!slots.length) return [];

  const [bookings, surveys] = await Promise.all([
    selectIn(
      db,
      'survey_bookings',
      'id, slot_id, name, email, manage_id, created_at',
      'slot_id',
      slots.map((s) => s.id)
    ),
    selectIn(db, 'surveys', 'id, slug, title, email_settings', 'id', [
      ...new Set(slots.map((s) => s.survey_id)),
    ]),
  ]);
  if (!bookings.length) return [];

  const sends = await selectIn(
    db,
    'survey_email_sends',
    'booking_id, reminder_key',
    'booking_id',
    bookings.map((b) => b.id)
  );

  const slotById = new Map(slots.map((s) => [s.id, s]));
  const surveyById = new Map(
    surveys.map((s) => [s.id, { ...s, settings: normalizeEmailSettings(s.email_settings) }])
  );
  const sentByBooking = new Map();
  for (const s of sends) {
    if (!sentByBooking.has(s.booking_id)) sentByBooking.set(s.booking_id, new Set());
    sentByBooking.get(s.booking_id).add(s.reminder_key);
  }

  return bookings
    .map((b) => {
      const slotRow = slotById.get(b.slot_id);
      const survey = surveyById.get(slotRow?.survey_id);
      if (!slotRow || !survey) return null;
      const slot = {
        id: slotRow.id,
        date: slotRow.slot_date,
        start: hhmm(slotRow.start_time),
        end: hhmm(slotRow.end_time),
      };
      return {
        bookingId: b.id,
        createdAt: b.created_at,
        slot,
        reminders: survey.settings.reminders,
        sentKeys: sentByBooking.get(b.id) ?? new Set(),
        group: { manageId: b.manage_id, name: b.name, email: b.email, survey, slots: [slot] },
      };
    })
    .filter(Boolean);
}

/** Rezerwuje wysylke wpisem w survey_email_sends; zwraca false, gdy inne uruchomienie juz ja przejelo. */
async function claim(db, bookingId, key, status = 'sent') {
  const { data, error } = await db
    .from('survey_email_sends')
    .upsert([{ booking_id: bookingId, reminder_key: key, status }], {
      onConflict: 'booking_id,reminder_key',
      ignoreDuplicates: true,
    })
    .select('booking_id');
  if (error) throw error;
  return data.length > 0;
}

async function release(db, bookingId, key) {
  const { error } = await db
    .from('survey_email_sends')
    .delete()
    .eq('booking_id', bookingId)
    .eq('reminder_key', key);
  if (error) log.error('survey_reminders.release', error, { booking_id: bookingId });
}

/**
 * Przypomnienia o terminach ankiet. Wywolywane przez Vercel Cron raz dziennie (vercel.json).
 * Tresc i termin wysylki ustawia sie w panelu przy ankiecie (surveys.email_settings).
 */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST')
    return res.status(405).json({ error: 'Method not allowed' });
  if (!isCronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });

  const db = getSupabaseAdmin();
  if (!db) return res.status(500).json({ error: 'Supabase not configured' });

  const started = Date.now();
  const now = DateTime.now();
  try {
    const items = await loadUpcoming(db, now);
    const { send, skip } = selectDueReminders(items, now);
    const byBooking = new Map(items.map((i) => [i.bookingId, i]));

    for (const { bookingId, reminder } of skip) await claim(db, bookingId, reminder.key, 'skipped');

    let sent = 0;
    let failed = 0;
    let deferred = 0;
    const queue = [...send];
    const worker = async () => {
      while (queue.length) {
        if (Date.now() - started > TIME_BUDGET_MS) {
          deferred += queue.length;
          queue.length = 0;
          return;
        }
        const { bookingId, reminder } = queue.shift();
        const item = byBooking.get(bookingId);
        if (!(await claim(db, bookingId, reminder.key))) continue;
        try {
          await sendTemplate(item.group, reminder, templateVars(item.group, item.slot));
          sent += 1;
        } catch (err) {
          failed += 1;
          await release(db, bookingId, reminder.key);
          log.error('survey_reminders.send', err, { booking_id: bookingId, email: redact(item.group.email) });
        }
      }
    };
    await Promise.all(Array.from({ length: SEND_CONCURRENCY }, worker));

    const summary = { checked: items.length, sent, failed, skipped: skip.length, deferred };
    log.info('survey_reminders.done', summary);
    return res.status(failed ? 207 : 200).json(summary);
  } catch (err) {
    log.error('survey_reminders', err);
    return res.status(500).json({ error: err.message });
  }
}
