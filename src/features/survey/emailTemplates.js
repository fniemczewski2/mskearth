// Szablony e-maili ankiet zapisow: wspolne dla panelu (edycja, podglad) i serwera (wysylka).
// Modul nie moze zalezec od przegladarki ani od Node.

export const PLACEHOLDERS = [
  { key: 'imie', label: 'imię i nazwisko z formularza' },
  { key: 'tytul', label: 'tytuł ankiety' },
  {
    key: 'data',
    label: 'data terminu (w przypomnieniu: terminu, którego dotyczy; w pozostałych: pierwszego)',
  },
  { key: 'godzina', label: 'godziny terminu, np. 12:00-13:00' },
  { key: 'terminy', label: 'lista wszystkich zarezerwowanych terminów, każdy w osobnej linii' },
  { key: 'link', label: 'link do samodzielnej zmiany terminu lub rezygnacji' },
];

// Litery z polskimi znakami, zeby literowka typu {imię} byla zgloszona jako nieznany znacznik.
const PLACEHOLDER_RE = /\{([\p{L}\d_]+)\}/gu;

export const SUBJECT_MAX_LENGTH = 200;
export const BODY_MAX_LENGTH = 5000;
export const MAX_REMINDERS = 5;
export const MAX_DAYS_BEFORE = 60;

const SIGNATURE = 'Fundacja Przyjaciół Młodzieżowego Strajku Klimatycznego';

export const DEFAULT_CONFIRMATION = {
  enabled: true,
  subject: 'Potwierdzenie zapisu: {tytul}',
  body: `Cześć {imie},

dziękujemy za zapis na: {tytul}.

Twoje terminy:
{terminy}

Jeśli chcesz zmienić termin albo zrezygnować, skorzystaj z linku:
{link}

${SIGNATURE}`,
};

export const DEFAULT_CANCELLATION = {
  enabled: true,
  subject: 'Anulowano zapis: {tytul}',
  body: `Cześć {imie},

anulowaliśmy Twój zapis na: {tytul}.

Anulowane terminy:
{terminy}

Jeśli to pomyłka, zapisz się ponownie przez formularz ankiety.

${SIGNATURE}`,
};

export const DEFAULT_REMINDER = {
  enabled: true,
  daysBefore: 1,
  subject: 'Przypomnienie: {tytul}, {data}',
  body: `Cześć {imie},

przypominamy o Twoim terminie: {data}, {godzina}.

Jeśli nie możesz przyjść, zmień termin albo zrezygnuj:
{link}

${SIGNATURE}`,
};

/** Klucz przypomnienia: staly po zapisie, wiec zmiana tresci lub terminu wysylki nie powoduje ponownej wysylki. */
export function newReminderKey() {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const text = (value, fallback, max) =>
  typeof value === 'string' && value.trim() ? value.slice(0, max) : fallback;

function normalizeTemplate(raw, defaults) {
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    subject: text(raw?.subject, defaults.subject, SUBJECT_MAX_LENGTH),
    body: text(raw?.body, defaults.body, BODY_MAX_LENGTH),
  };
}

function normalizeDays(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_REMINDER.daysBefore;
  return Math.min(MAX_DAYS_BEFORE, Math.max(0, n));
}

/**
 * Ustawienia e-maili ankiety z kolumny surveys.email_settings uzupelnione wartosciami domyslnymi.
 * Brak ustawien (null) oznacza: potwierdzenie, anulowanie i jedno przypomnienie dzien przed terminem.
 */
export function normalizeEmailSettings(raw) {
  const reminders = Array.isArray(raw?.reminders)
    ? raw.reminders.slice(0, MAX_REMINDERS).map((r, i) => ({
        key: typeof r?.key === 'string' && r.key ? r.key.slice(0, 40) : `r${i + 1}`,
        daysBefore: normalizeDays(r?.daysBefore),
        ...normalizeTemplate(r, DEFAULT_REMINDER),
      }))
    : [{ key: 'r1', ...DEFAULT_REMINDER }];

  return {
    confirmation: normalizeTemplate(raw?.confirmation, DEFAULT_CONFIRMATION),
    cancellation: normalizeTemplate(raw?.cancellation, DEFAULT_CANCELLATION),
    reminders,
  };
}

/** Wstawia wartosci w miejsce {klucz}. Nieznane znaczniki zostaja bez zmian, zeby literowka byla widoczna. */
export function renderTemplate(template, vars) {
  return String(template ?? '').replace(PLACEHOLDER_RE, (match, key) =>
    Object.hasOwn(vars, key) ? String(vars[key] ?? '') : match
  );
}

/** Znaczniki w tekscie, ktorych nie ma na liscie PLACEHOLDERS (do ostrzezenia w panelu). */
export function unknownPlaceholders(template) {
  const known = new Set(PLACEHOLDERS.map((p) => p.key));
  const found = [...String(template ?? '').matchAll(PLACEHOLDER_RE)].map((m) => m[1]);
  return [...new Set(found.filter((key) => !known.has(key)))];
}

/** Opis terminu wysylki przypomnienia dla panelu. */
export function daysBeforeLabel(days) {
  if (days === 0) return 'w dniu terminu';
  if (days === 1) return 'dzień przed terminem';
  if (days === 7) return 'tydzień przed terminem';
  if (days === 14) return 'dwa tygodnie przed terminem';
  return `${days} dni przed terminem`;
}
