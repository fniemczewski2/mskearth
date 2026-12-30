import { DEFAULT_LANG, LANGS, PARTNER_HOSTS, SITE_HOST } from '../../src/shared/config/site.js';

export { DEFAULT_LANG, LANGS, SITE_HOST };

const withWww = (host) => [host, `www.${host}`];

export const RETURN_HOSTS = new Set([SITE_HOST, ...PARTNER_HOSTS].flatMap(withWww));

export const ALLOWED_ORIGINS = new Set([
  ...[...RETURN_HOSTS].map((host) => `https://${host}`),
  'https://sites.google.com',
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173', 'http://localhost:3000'] : []),
]);

/** Limity zapytan: max prob w oknie windowSec sekund, liczone na adres IP. */
export const RATE_LIMITS = {
  checkout: { max: 5, windowSec: 60 },
  newsletter: { max: 3, windowSec: 3600 },
  survey: { max: 10, windowSec: 3600 },
  surveyManage: { max: 30, windowSec: 3600 },
  contact: { max: 5, windowSec: 3600 },
  // failClosed: bez dzialajacego Redis zadanie jest odrzucane (dostep do danych platniczych).
  portal: { max: 10, windowSec: 3600, failClosed: true },
  confirm: { max: 20, windowSec: 3600 },
  finance: { max: 120, windowSec: 3600, failClosed: true },
  automation: { max: 60, windowSec: 3600, failClosed: true },
};

export const UPSTREAM_TIMEOUT_MS = 10_000;
export const UPSTASH_TIMEOUT_MS = 2000;
export const STRIPE_TIMEOUT_MS = 15_000;
export const MEMORY_LIMIT_MAX_KEYS = 5000;
export const SLACK_TIMEOUT_MS = 8000;
export const CAPTCHA_TOKEN_MAX_LENGTH = 2048;

export const SEO_DESCRIPTION_LENGTH = 155;
export const APP_SHELL = { cacheMs: 60_000, timeoutMs: 4000 };
export const OG_IMAGE_SIZE = { width: 1200, height: 630 };
export const RSS_FEED = { limit: 20, summaryLength: 400, cacheSeconds: 900 };

/** Jak dlugo link z potwierdzenia wplaty otwiera panel zarzadzania subskrypcja. */
export const MANAGE_LINK_TTL_SECONDS = 24 * 60 * 60;
export const FINANCE_MAX_SUBSCRIPTIONS = 1000;

export const SURVEY_REMINDERS = {
  queryChunk: 200,
  sendConcurrency: 4,
  // Zapas czasu na odpowiedz przed limitem funkcji; reszta przypomnien pojdzie w nastepnym uruchomieniu.
  timeBudgetMs: 45_000,
};

export const SLACK_REMINDERS = {
  nameConcurrency: 5,
  // Ponowna reczna wysylka w tym czasie wymaga potwierdzenia (ochrona przed podwojnym kliknieciem).
  repeatGuardMs: 10 * 60 * 1000,
};

// Zmien wersje, gdy zmieni sie tresc zgody/klauzuli na stronie ankiety.
export const SURVEY_CONSENT_VERSION = 'survey-2026-10';
