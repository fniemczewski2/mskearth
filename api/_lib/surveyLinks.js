import crypto from 'node:crypto';

import { SITE_URL } from '../../src/shared/config/site.js';
import { log } from './log.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE_LENGTH = 32;

let warnedFallback = false;

/**
 * Klucz podpisu linkow do zmiany rezerwacji. Zalecany: SURVEY_LINK_SECRET. Bez niego klucz jest
 * wyprowadzany z klucza secret Supabase; jego rotacja uniewazni wtedy wszystkie wyslane linki.
 */
function secret() {
  const own = process.env.SURVEY_LINK_SECRET;
  if (own) return own;
  const base =
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) return null;
  if (!warnedFallback) {
    warnedFallback = true;
    log.warn('survey_links.secret_fallback', { hint: 'Ustaw SURVEY_LINK_SECRET' });
  }
  return crypto.createHash('sha256').update(`survey-link:${base}`).digest('hex');
}

const sign = (key, manageId) =>
  crypto.createHmac('sha256', key).update(manageId).digest('base64url').slice(0, SIGNATURE_LENGTH);

/**
 * Token do samodzielnej zmiany rezerwacji: identyfikator grupy zapisow i jego podpis HMAC.
 * Token nie jest zapisywany w bazie; da sie go odtworzyc z manage_id, np. przy wysylce przypomnienia.
 */
export function createManageToken(manageId) {
  const key = secret();
  if (!key || !UUID_RE.test(manageId ?? '')) return null;
  return `${manageId}.${sign(key, manageId)}`;
}

/** Zwraca manage_id z poprawnie podpisanego tokenu albo null. */
export function verifyManageToken(token) {
  const key = secret();
  if (!key || typeof token !== 'string') return null;
  const [manageId, signature] = token.split('.');
  if (!UUID_RE.test(manageId ?? '') || typeof signature !== 'string') return null;

  const expected = Buffer.from(sign(key, manageId));
  const got = Buffer.from(signature);
  if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) return null;
  return manageId;
}

/** Link umieszczany w e-mailach. Token jest we fragmencie (#), wiec nie trafia do logow serwera ani naglowka Referer. */
export function manageLink(slug, manageId) {
  const token = createManageToken(manageId);
  if (!token || !slug) return '';
  return `${SITE_URL}/pl/ankieta/${encodeURIComponent(slug)}/rezerwacja#t=${token}`;
}
