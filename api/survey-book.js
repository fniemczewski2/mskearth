import { z } from 'zod';

import { EMAIL_MAX_LENGTH, NAME_MAX_LENGTH } from '../src/shared/config/site.js';
import { applyCors } from './_lib/cors.js';
import { verifyCaptcha } from './_lib/captcha.js';
import { SURVEY_CONSENT_VERSION } from './_lib/config.js';
import { log, redact } from './_lib/log.js';
import { msg } from './_lib/messages.js';
import { rejectIfLimited } from './_lib/rateLimit.js';
import { getSupabaseAdmin } from './_lib/supabaseAdmin.js';
import { afterBooking, loadGroup, sendTemplate, templateVars } from './_lib/surveyEmail.js';
import { verifyManageToken } from './_lib/surveyLinks.js';

const SlotIds = z.array(z.string().uuid()).max(50);
const Token = z.string().trim().min(10).max(200);

const BookSchema = z.object({
  action: z.literal('book').optional().default('book'),
  slug: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(NAME_MAX_LENGTH),
  email: z.string().trim().toLowerCase().email().max(EMAIL_MAX_LENGTH),
  slotIds: SlotIds.min(1),
  consent: z.literal(true),
  company: z.string().optional().default(''),
  captcha: z.string().optional(),
});

const ManageSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('view'), token: Token }),
  z.object({ action: z.literal('update'), token: Token, slotIds: SlotIds.min(1) }),
  z.object({ action: z.literal('cancel'), token: Token }),
]);

// Kody bledow z funkcji SQL book_survey_slots i update_survey_booking -> status HTTP.
const KNOWN = {
  survey_not_found: 404,
  booking_not_found: 404,
  survey_closed: 409,
  invalid_slots: 400,
  too_many_slots: 409,
  slot_past: 409,
  slot_full: 409,
  already_booked: 409,
};

function sqlError(res, req, error, context) {
  const [code, slotId] = String(error?.message ?? '').split(':');
  if (KNOWN[code]) return res.status(KNOWN[code]).json({ code, slotId: slotId ?? null, error: code });
  log.error(context, error);
  return res.status(500).json({ code: 'server', error: msg(req, 'surveyFailed') });
}

/**
 * Zapisy na terminy ankiety (POST).
 * action "book" (domyslnie): zapis przez formularz, potem potwierdzenie e-mailem z linkiem do zmiany.
 * action "view" | "update" | "cancel": samodzielna zmiana rezerwacji; uprawnia podpisany token z linku.
 */
export default async function handler(req, res) {
  if (applyCors(req, res)) return;

  const action = req.body?.action ?? 'book';
  if (action === 'book') return book(req, res);

  if (await rejectIfLimited(req, res, 'surveyManage')) return;
  const parsed = ManageSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ code: 'invalid', error: msg(req, 'invalid') });

  const manageId = verifyManageToken(parsed.data.token);
  if (!manageId) {
    log.security('survey_token_invalid', req);
    return res.status(404).json({ code: 'booking_not_found', error: 'booking_not_found' });
  }

  const db = getSupabaseAdmin();
  if (!db) return res.status(500).json({ code: 'server', error: msg(req, 'server') });

  try {
    if (parsed.data.action === 'view') return await view(req, res, db, manageId);
    if (parsed.data.action === 'update') return await update(req, res, db, manageId, parsed.data.slotIds);
    return await cancel(req, res, db, manageId);
  } catch (err) {
    log.error(`survey.${parsed.data.action}`, err);
    return res.status(500).json({ code: 'server', error: msg(req, 'surveyFailed') });
  }
}

async function book(req, res) {
  if (await rejectIfLimited(req, res, 'survey')) return;

  const parsed = BookSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid', error: msg(req, 'invalid') });
  }
  const { slug, name, email, slotIds, company, captcha } = parsed.data;

  if (company) {
    log.security('honeypot', req, { form: 'survey' });
    return res.status(400).json({ code: 'invalid', error: msg(req, 'invalid') });
  }
  if (!(await verifyCaptcha(captcha, req))) {
    log.security('captcha_failed', req, { form: 'survey' });
    return res.status(400).json({ code: 'captcha', error: msg(req, 'captcha') });
  }

  const db = getSupabaseAdmin();
  if (!db) return res.status(500).json({ code: 'server', error: msg(req, 'server') });

  const { data, error } = await db.rpc('book_survey_slots', {
    p_slug: slug,
    p_name: name,
    p_email: email,
    p_slot_ids: slotIds,
    p_consent_version: SURVEY_CONSENT_VERSION,
  });
  if (error) {
    log.info('survey.book_rejected', { email: redact(email), reason: String(error.message).split(':')[0] });
    return sqlError(res, req, error, 'survey.book');
  }

  const emailSent = await afterBooking(db, { slug, email, slotIds });
  return res.status(201).json({ ok: true, booked: data, emailSent });
}

/** Rezerwacja i aktualna lista terminow ankiety (z liczbami wolnych miejsc) do strony zmiany rezerwacji. */
async function view(req, res, db, manageId) {
  const group = await loadGroup(db, manageId);
  if (!group) return res.status(404).json({ code: 'booking_not_found', error: 'booking_not_found' });

  const { data: survey, error } = await db.rpc('get_survey_public', { p_slug: group.survey.slug });
  if (error) throw error;

  return res.status(200).json({
    survey,
    booking: {
      name: group.name,
      slots: group.slots.map(({ id, date, start, end, past }) => ({ id, date, start, end, past })),
    },
  });
}

async function update(req, res, db, manageId, slotIds) {
  const { error } = await db.rpc('update_survey_booking', {
    p_manage_id: manageId,
    p_slot_ids: slotIds,
    p_consent_version: SURVEY_CONSENT_VERSION,
  });
  if (error) return sqlError(res, req, error, 'survey.update');

  // Po zmianie darczynca dostaje potwierdzenie z aktualna lista terminow.
  const group = await loadGroup(db, manageId);
  let emailSent = false;
  if (group) {
    try {
      emailSent = await sendTemplate(group, group.settings.confirmation, templateVars(group));
    } catch (err) {
      log.error('survey.update_email', err, { email: redact(group.email) });
    }
  }
  return res.status(200).json({ ok: true, emailSent });
}

async function cancel(req, res, db, manageId) {
  const group = await loadGroup(db, manageId);
  if (!group) return res.status(404).json({ code: 'booking_not_found', error: 'booking_not_found' });

  const future = group.slots.filter((s) => !s.past);
  if (!future.length) return res.status(409).json({ code: 'slot_past', error: 'slot_past' });

  // Terminy, ktore juz minely, zostaja w rezerwacji (historia); anulowane sa tylko przyszle.
  const { error } = await db.rpc('update_survey_booking', {
    p_manage_id: manageId,
    p_slot_ids: group.slots.filter((s) => s.past).map((s) => s.id),
    p_consent_version: SURVEY_CONSENT_VERSION,
  });
  if (error) return sqlError(res, req, error, 'survey.cancel');

  let emailSent = false;
  try {
    const cancelled = { ...group, slots: future };
    emailSent = await sendTemplate(cancelled, group.settings.cancellation, templateVars(cancelled));
  } catch (err) {
    log.error('survey.cancel_email', err, { email: redact(group.email) });
  }
  return res.status(200).json({ ok: true, emailSent });
}
