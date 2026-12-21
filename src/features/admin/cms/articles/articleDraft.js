// Szkic artykulu w localStorage tej przegladarki: chroni tekst przed odswiezeniem strony lub wylogowaniem.

const PREFIX = 'msk-article-draft:';
export const DRAFT_VERSION = 1;
// Szkice starsze niz 30 dni sa usuwane przy otwarciu panelu.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const draftKey = (id) => `${PREFIX}${id ?? 'new'}`;

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveDraft(id, data) {
  try {
    storage()?.setItem(
      draftKey(id),
      JSON.stringify({ v: DRAFT_VERSION, savedAt: new Date().toISOString(), data })
    );
    return true;
  } catch {
    // Brak miejsca lub zablokowany storage: szkic jest tylko udogodnieniem.
    return false;
  }
}

export function loadDraft(id) {
  try {
    const raw = storage()?.getItem(draftKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.v !== DRAFT_VERSION || !parsed.data || typeof parsed.savedAt !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraft(id) {
  try {
    storage()?.removeItem(draftKey(id));
  } catch {
    // ignorujemy
  }
}

export function pruneDrafts(now = Date.now()) {
  const s = storage();
  if (!s) return;
  const keys = [];
  try {
    for (let i = 0; i < s.length; i += 1) keys.push(s.key(i));
  } catch {
    return;
  }
  for (const key of keys) {
    if (!key?.startsWith(PREFIX)) continue;
    let savedAt = NaN;
    try {
      savedAt = Date.parse(JSON.parse(s.getItem(key) ?? 'null')?.savedAt ?? '');
    } catch {
      // uszkodzony wpis - usuwamy
    }
    try {
      if (!Number.isFinite(savedAt) || now - savedAt > MAX_AGE_MS) s.removeItem(key);
    } catch {
      // ignorujemy
    }
  }
}

/** Lokalny czas w formacie <input type="datetime-local">. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
