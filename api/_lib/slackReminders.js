import { DateTime } from 'luxon';
import { SLACK_REMINDERS, SLACK_TIMEOUT_MS } from './config.js';

// Harmonogram z vercel.json (crons): poniedzialki 10:00 UTC. Test pilnuje, zeby obie wartosci byly zgodne.
export const SLACK_CRON_SCHEDULE = '0 10 * * 1';
const CRON_WEEKDAY = 1;
const CRON_HOUR_UTC = 10;
const TIMEZONE = 'Europe/Warsaw';
// Poniedzialek, od ktorego liczone sa tygodnie; wysylka w tygodniach o parzystym numerze.
const WEEK_ZERO = Date.UTC(2024, 0, 8);
const WEEK_MS = 7 * 86_400_000;

// Opcje kolumny statusu liczone jako zadanie otwarte (Do zrobienia, W trakcie, Zawieszone).
const OPEN_STATUS_VALUES = new Set(['OptHLOTJ6CC', 'OptNYET7N6L', 'OptHERGQPA4']);
export const OPEN_STATUS_LABEL = 'Do zrobienia, W trakcie lub Zawieszone';

export const SLACK_USER_ID_RE = /^[UW][A-Z0-9]{6,20}$/;

/** Konfiguracja z env czytana przy kazdym wywolaniu (zmiana w Vercelu nie wymaga zmian w kodzie). */
export function slackConfig() {
  const config = {
    token: process.env.SLACK_BOT_TOKEN,
    listId: process.env.SLACK_LIST_ID,
    listUrl: process.env.SLACK_LIST_URL,
    statusCol: process.env.SLACK_STATUS_COL,
    assigneeCol: process.env.SLACK_ASSIGNEE_COL,
    titleCol: process.env.SLACK_TITLE_COL,
  };
  const required = {
    SLACK_BOT_TOKEN: config.token,
    SLACK_LIST_ID: config.listId,
    SLACK_STATUS_COL: config.statusCol,
    SLACK_ASSIGNEE_COL: config.assigneeCol,
    SLACK_TITLE_COL: config.titleCol,
  };
  config.missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  return config;
}

async function slackApi(config, method, body) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
  });
  const data = await res.json();
  if (!data.ok) throw Object.assign(new Error(`${method}: ${data.error}`), { code: data.error });
  return data;
}

function extractText(element) {
  if (Array.isArray(element)) return element.map(extractText).join('');
  if (element && typeof element === 'object') {
    if (typeof element.text === 'string') return element.text;
    for (const key of ['elements', 'rich_text']) {
      if (key in element) return extractText(element[key]);
    }
  }
  return '';
}

export async function getAllListItems(config) {
  const items = [];
  let cursor;
  do {
    const data = await slackApi(config, 'slackLists.items.list', {
      list_id: config.listId,
      include_list: false,
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    items.push(...(data.items || []));
    cursor = data.response_metadata?.next_cursor;
  } while (cursor);
  return items;
}

/** Otwarte zadania pogrupowane wedlug przypisanych osob: { U123: ['Zadanie', ...] }. */
export function groupTasksByUser(items, config) {
  const tasksByUser = {};
  for (const rec of items) {
    let isOpen = false;
    let taskName = 'Zadanie bez nazwy';
    let assignees = [];

    for (const field of rec.fields || []) {
      if (field.column_id === config.statusCol) {
        const selected = field.select || [];
        isOpen = selected.length > 0 && OPEN_STATUS_VALUES.has(selected[0]);
      } else if (field.column_id === config.assigneeCol) {
        assignees = field.user || [];
      } else if (field.column_id === config.titleCol) {
        taskName = field.text || extractText(field.rich_text || []) || taskName;
      }
    }

    if (isOpen) {
      for (const userId of assignees) (tasksByUser[userId] ||= []).push(taskName);
    }
  }
  return tasksByUser;
}

/** Tresc dwoch wiadomosci: krotkiej glownej i listy zadan w watku pod nia. */
export function buildMessages(tasks, listUrl) {
  return {
    main: `Cześć! Przypominam o zadaniach na agendzie${listUrl ? ` (<${listUrl}|zobacz>)` : ''}. Szczegóły znajdziesz w wątku tej wiadomości.`,
    thread: `Twoje bieżące zadania (${OPEN_STATUS_LABEL}):\n\n${tasks.map((t) => `• ${t}`).join('\n')}`,
  };
}

export async function sendReminders(config, tasksByUser) {
  const results = [];
  for (const [userId, tasks] of Object.entries(tasksByUser)) {
    const { main, thread } = buildMessages(tasks, config.listUrl);
    try {
      const posted = await slackApi(config, 'chat.postMessage', { channel: userId, text: main });
      await slackApi(config, 'chat.postMessage', { channel: userId, text: thread, thread_ts: posted.ts });
      results.push({ userId, tasks: tasks.length, ok: true });
    } catch (err) {
      results.push({ userId, tasks: tasks.length, ok: false, error: err.code ?? err.message });
    }
  }
  return results;
}

/**
 * Imiona osob ze Slacka (users.info, uprawnienie users:read). Bez uprawnienia zwraca pusta mape
 * i kod bledu, a panel pokazuje identyfikatory.
 */
export async function resolveNames(config, userIds) {
  const names = {};
  let error = null;
  const queue = [...userIds];
  const worker = async () => {
    while (queue.length && !error) {
      const id = queue.shift();
      try {
        const { user } = await slackApi(config, 'users.info', { user: id });
        names[id] = user?.profile?.real_name || user?.real_name || user?.name || null;
      } catch (err) {
        if (err.code === 'missing_scope' || err.code === 'not_allowed_token_type') error = err.code;
      }
    }
  };
  await Promise.all(Array.from({ length: SLACK_REMINDERS.nameConcurrency }, worker));
  return { names, error };
}

/**
 * Numer tygodnia liczony od stalego poniedzialku (2024-01-08) w strefie Europe/Warsaw.
 * Parzystosc nie "przeskakuje" na przelomie lat 53-tygodniowych, w przeciwienstwie do numeru ISO.
 */
export function weekIndexWarsaw(date = new Date()) {
  const [y, m, d] = date.toLocaleDateString('en-CA', { timeZone: TIMEZONE }).split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - WEEK_ZERO) / WEEK_MS);
}

export const isSendWeek = (date = new Date()) => weekIndexWarsaw(date) % 2 === 0;

/** Najblizsze uruchomienie crona, ktore wysle przypomnienia (poniedzialek 10:00 UTC w tygodniu parzystym). */
export function nextScheduledSend(now = new Date()) {
  let candidate = DateTime.fromJSDate(now, { zone: 'utc' }).set({
    hour: CRON_HOUR_UTC,
    minute: 0,
    second: 0,
    millisecond: 0,
  });
  candidate = candidate.plus({ days: (CRON_WEEKDAY - candidate.weekday + 7) % 7 });
  if (candidate.toMillis() <= now.getTime()) candidate = candidate.plus({ weeks: 1 });
  while (!isSendWeek(candidate.toJSDate())) candidate = candidate.plus({ weeks: 1 });
  return candidate.toISO();
}
