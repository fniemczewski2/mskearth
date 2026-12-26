import { UPSTREAM_TIMEOUT_MS } from './config.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const oneLine = (value) =>
  String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
const encodeHeader = (value) => `=?UTF-8?B?${Buffer.from(oneLine(value), 'utf8').toString('base64')}?=`;

function configError(message) {
  const err = new Error(message);
  err.code = 'gmail_config';
  return err;
}

const VARS = ['CLIENT_ID', 'CLIENT_SECRET', 'REFRESH_TOKEN'];

/**
 * Dane klienta OAuth dla danego zastosowania. "survey" uzywa GOOGLE_SURVEY_* (osobny klient do ankiet),
 * a gdy zadna z tych zmiennych nie jest ustawiona - wspolnych GOOGLE_*. Czesciowo ustawiony
 * komplet GOOGLE_SURVEY_* to blad konfiguracji (bez cichego mieszania dwoch klientow).
 */
export function googleCredentials(account = 'default', env = process.env) {
  const own = account === 'survey' ? VARS.map((v) => env[`GOOGLE_SURVEY_${v}`]) : [];
  if (own.some(Boolean)) {
    if (!own.every(Boolean)) {
      throw configError(
        'Ustaw wszystkie trzy: GOOGLE_SURVEY_CLIENT_ID, GOOGLE_SURVEY_CLIENT_SECRET, GOOGLE_SURVEY_REFRESH_TOKEN.'
      );
    }
    const [clientId, clientSecret, refreshToken] = own;
    return { clientId, clientSecret, refreshToken, source: 'GOOGLE_SURVEY_*' };
  }
  const [clientId, clientSecret, refreshToken] = VARS.map((v) => env[`GOOGLE_${v}`]);
  if (!clientId || !clientSecret || !refreshToken) {
    throw configError('Brak GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET lub GOOGLE_REFRESH_TOKEN.');
  }
  return { clientId, clientSecret, refreshToken, source: 'GOOGLE_*' };
}

async function accessToken(account) {
  const { clientId, clientSecret, refreshToken } = googleCredentials(account);
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`Google OAuth HTTP ${res.status}`);
    err.code = `gmail_oauth_${res.status}`;
    throw err;
  }
  return (await res.json()).access_token;
}

/**
 * Wysyla wiadomosc tekstowa przez Gmail API (zakres gmail.send) z konta,
 * dla ktorego wystawiono GOOGLE_REFRESH_TOKEN. Naglowki sa czyszczone ze znakow nowej linii.
 */
export async function sendMail({ to, replyTo, subject, text, account = 'default' }) {
  if (!to) throw configError('Brak CONTACT_RECIPIENT.');

  const mime = [
    `To: ${oneLine(to)}`,
    replyTo ? `Reply-To: ${oneLine(replyTo)}` : null,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(String(text ?? ''), 'utf8').toString('base64'),
  ]
    .filter((line) => line !== null)
    .join('\r\n');

  const res = await fetch(SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(account)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(mime, 'utf8').toString('base64url') }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`Gmail send HTTP ${res.status}`);
    err.code = `gmail_${res.status}`;
    throw err;
  }
}
