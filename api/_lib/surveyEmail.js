import crypto from 'node:crypto';
import { DateTime } from 'luxon';

import { CONTACT_EMAIL } from '../../src/shared/config/site.js';
import { normalizeEmailSettings, renderTemplate } from '../../src/features/survey/emailTemplates.js';
import { formatDay } from '../../src/features/survey/slots.js';
import { sendMail } from './gmail.js';
import { log, redact } from './log.js';
import { manageLink } from './surveyLinks.js';

export const SURVEY_TIMEZONE = 'Europe/Warsaw';
const MISSING_COLUMN = new Set(['42703', 'PGRST204']);

const hhmm = (time) => String(time ?? '').slice(0, 5);

export function slotStart(slot) {
  return DateTime.fromISO(`${slot.date}T${hhmm(slot.start)}`, { zone: SURVEY_TIMEZONE });
}

const slotLine = (slot) => `${formatDay(slot.date, 'pl')}, ${hhmm(slot.start)}-${hhmm(slot.end)}`;

/** Wartosci znacznikow szablonu dla grupy zapisow; `slot` wskazuje termin dla {data} i {godzina}. */
export function templateVars(group, slot = group.slots[0]) {
  return {
    imie: group.name,
    tytul: group.survey.title,
    data: slot ? formatDay(slot.date, 'pl') : '',
    godzina: slot ? `${hhmm(slot.start)}-${hhmm(slot.end)}` : '',
    terminy: group.slots.map((s) => `- ${slotLine(s)}`).join('\n'),
    link: manageLink(group.survey.slug, group.manageId),
  };
}

function isMissingColumn(error) {
  return MISSING_COLUMN.has(error?.code);
}

/**
 * Grupa zapisow (jedno wyslanie formularza) wraz z ankieta i terminami.
 * Zwraca null, gdy grupy nie ma. Rzuca blad z kodem email_migration_missing przed wdrozeniem migracji.
 */
export async function loadGroup(db, manageId) {
  const { data: bookings, error } = await db
    .from('survey_bookings')
    .select('id, survey_id, slot_id, name, email, created_at')
    .eq('manage_id', manageId);
  if (error) {
    if (isMissingColumn(error))
      throw Object.assign(new Error('Brak migracji e-maili ankiet'), { code: 'email_migration_missing' });
    throw error;
  }
  if (!bookings?.length) return null;

  const surveyId = bookings[0].survey_id;
  const [surveyRes, slotsRes] = await Promise.all([
    db
      .from('surveys')
      .select('id, slug, title, closed, max_slots_per_user, email_settings')
      .eq('id', surveyId)
      .maybeSingle(),
    db
      .from('survey_slots')
      .select('id, slot_date, start_time, end_time')
      .in(
        'id',
        bookings.map((b) => b.slot_id)
      ),
  ]);
  if (surveyRes.error) throw surveyRes.error;
  if (slotsRes.error) throw slotsRes.error;
  if (!surveyRes.data) return null;

  const now = DateTime.now();
  const slotById = new Map(slotsRes.data.map((s) => [s.id, s]));
  const slots = bookings
    .map((b) => {
      const s = slotById.get(b.slot_id);
      if (!s) return null;
      const slot = {
        bookingId: b.id,
        id: s.id,
        date: s.slot_date,
        start: hhmm(s.start_time),
        end: hhmm(s.end_time),
      };
      return { ...slot, past: slotStart(slot) <= now };
    })
    .filter(Boolean)
    .sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));

  return {
    manageId,
    name: bookings[0].name,
    email: bookings[0].email,
    survey: surveyRes.data,
    settings: normalizeEmailSettings(surveyRes.data.email_settings),
    slots,
  };
}

/** Wysyla wiadomosc z szablonu. Zwraca true po wyslaniu, false gdy szablon jest wylaczony. */
export async function sendTemplate(group, template, vars) {
  if (!template?.enabled) return false;
  await sendMail({
    account: 'survey',
    to: group.email,
    replyTo: process.env.CONTACT_RECIPIENT ?? CONTACT_EMAIL,
    subject: renderTemplate(template.subject, vars),
    text: renderTemplate(template.body, vars),
  });
  return true;
}

/**
 * Po zapisie przez formularz: przypisuje zapisom wspolny manage_id (podstawa linku do zmiany rezerwacji)
 * i wysyla potwierdzenie. Bledy nie cofaja zapisu; zwraca, czy wiadomosc zostala wyslana.
 */
export async function afterBooking(db, { slug, email, slotIds }) {
  try {
    const { data: survey, error: surveyError } = await db
      .from('surveys')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (surveyError || !survey) throw surveyError ?? new Error('Nie znaleziono ankiety po zapisie');

    const manageId = crypto.randomUUID();
    const { error } = await db
      .from('survey_bookings')
      .update({ manage_id: manageId })
      .eq('survey_id', survey.id)
      .eq('email', email)
      .in('slot_id', slotIds)
      .is('manage_id', null);
    if (error) {
      if (isMissingColumn(error)) {
        log.error('survey.email_migration_missing', error);
        return false;
      }
      throw error;
    }

    const group = await loadGroup(db, manageId);
    if (!group) return false;
    return await sendTemplate(group, group.settings.confirmation, templateVars(group));
  } catch (err) {
    log.error('survey.confirmation', err, { email: redact(email) });
    return false;
  }
}

// ---------------------------------------------------------------- przypomnienia

/**
 * Wybiera przypomnienia do wyslania. Przypomnienie "N dni przed" jest nalezne od dnia (strefa Warszawy)
 * przypadajacego N dni przed terminem, do rozpoczecia terminu. Pomijane sa przypomnienia, ktorych dzien
 * minal, zanim powstal zapis. Gdy nalezne jest kilka naraz (np. po przerwie w dzialaniu crona), wysylane
 * jest tylko najblizsze terminowi, a pozostale sa oznaczane jako pominiete.
 *
 * Wejscie: [{ bookingId, createdAt, slot: { date, start }, reminders, sentKeys: Set }]
 * Wynik: { send: [{ bookingId, reminder }], skip: [{ bookingId, reminder }] }
 */
export function selectDueReminders(items, now = DateTime.now()) {
  const today = now.setZone(SURVEY_TIMEZONE).toISODate();
  const send = [];
  const skip = [];

  for (const item of items) {
    if (slotStart(item.slot) <= now) continue;
    const created = DateTime.fromISO(item.createdAt, { zone: 'utc' }).setZone(SURVEY_TIMEZONE).toISODate();
    const slotDay = DateTime.fromISO(item.slot.date, { zone: SURVEY_TIMEZONE });

    const due = item.reminders
      .filter((r) => r.enabled && !item.sentKeys.has(r.key))
      .map((r) => ({ reminder: r, dueDate: slotDay.minus({ days: r.daysBefore }).toISODate() }))
      .filter(({ dueDate }) => dueDate <= today && created <= dueDate)
      .sort((a, b) => a.reminder.daysBefore - b.reminder.daysBefore);

    if (!due.length) continue;
    send.push({ bookingId: item.bookingId, reminder: due[0].reminder });
    for (const { reminder } of due.slice(1)) skip.push({ bookingId: item.bookingId, reminder });
  }
  return { send, skip };
}
