import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SLACK_CRON_SCHEDULE,
  buildMessages,
  groupTasksByUser,
  isSendWeek,
  nextScheduledSend,
} from '../_lib/slackReminders.js';

vi.stubEnv('CRON_SECRET', 'cron-secret');
for (const [k, v] of Object.entries({
  SLACK_BOT_TOKEN: 'xoxb-test',
  SLACK_LIST_ID: 'F1',
  SLACK_STATUS_COL: 'ColS',
  SLACK_ASSIGNEE_COL: 'ColA',
  SLACK_TITLE_COL: 'ColT',
  SLACK_LIST_URL: 'https://slack.com/lists/x',
})) {
  vi.stubEnv(k, v);
}

const config = { statusCol: 'ColS', assigneeCol: 'ColA', titleCol: 'ColT' };
const item = (title, status, users) => ({
  fields: [
    { column_id: 'ColT', text: title },
    { column_id: 'ColS', select: [status] },
    { column_id: 'ColA', user: users },
  ],
});
const ITEMS = [
  item('Raport', 'OptHLOTJ6CC', ['UAAAAAAA1', 'UAAAAAAA2']),
  item('Plakat', 'OptNYET7N6L', ['UAAAAAAA1']),
  item('Zrobione', 'OptDONE', ['UAAAAAAA2']),
  item('Bez osoby', 'OptHLOTJ6CC', []),
];

describe('logika przypomnien', () => {
  it('grupuje otwarte zadania wedlug osob', () => {
    expect(groupTasksByUser(ITEMS, config)).toEqual({
      UAAAAAAA1: ['Raport', 'Plakat'],
      UAAAAAAA2: ['Raport'],
    });
  });

  it('buduje tresc wiadomosci i watku', () => {
    const m = buildMessages(['A', 'B'], 'https://x');
    expect(m.main).toContain('<https://x|zobacz>');
    expect(m.thread).toContain('• A\n• B');
  });

  it('wyznacza najblizszy poniedzialek wysylki o 10:00 UTC w tygodniu parzystym', () => {
    const next = new Date(nextScheduledSend(new Date('2026-11-27T12:00:00Z')));
    expect(next.getUTCDay()).toBe(1);
    expect(next.getUTCHours()).toBe(10);
    expect(isSendWeek(next)).toBe(true);
    expect(next.getTime() - Date.parse('2026-11-27T12:00:00Z')).toBeLessThan(15 * 86_400_000);
  });

  it('harmonogram zgadza sie z vercel.json', () => {
    const crons = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../vercel.json'), 'utf8')).crons;
    expect(crons.find((c) => c.path === '/api/slack-reminders').schedule).toBe(SLACK_CRON_SCHEDULE);
  });
});

// ---------------------------------------------------------------- handler

const inserted = [];
let lastRuns = [];
vi.mock('../_lib/supabaseAdmin.js', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      insert: async (row) => {
        inserted.push(row);
        return { error: null };
      },
      select: () => ({
        eq: () => ({ order: () => ({ limit: async () => ({ data: lastRuns, error: null }) }) }),
      }),
    }),
  }),
}));
vi.mock('../_lib/rateLimit.js', () => ({ rejectIfLimited: vi.fn().mockResolvedValue(false) }));
let admin = { id: 'u1', email: 'a@msk.earth' };
vi.mock('../_lib/adminAuth.js', () => ({ requireAdmin: async () => admin }));

const posted = [];
vi.stubGlobal(
  'fetch',
  vi.fn(async (url, opts) => {
    const method = url.split('/api/')[1];
    const body = JSON.parse(opts.body);
    const json = (data) => ({ json: async () => ({ ok: true, ...data }) });
    if (method === 'slackLists.items.list') return json({ items: ITEMS });
    if (method === 'users.info') return { json: async () => ({ ok: false, error: 'missing_scope' }) };
    if (method === 'chat.postMessage') {
      posted.push(body);
      return json({ ts: '1.0' });
    }
    throw new Error(`unexpected ${method}`);
  })
);

const { default: handler } = await import('../slack-reminders.js');

function call({ method = 'GET', auth = 'Bearer user-token', body, query = {} } = {}) {
  const res = {
    setHeader() {},
    status(c) {
      this.code = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    end() {
      return this;
    },
  };
  return handler(
    { method, headers: { origin: 'https://msk.earth', authorization: auth }, body, query },
    res
  ).then(() => res);
}

describe('/api/slack-reminders', () => {
  beforeEach(() => {
    inserted.length = 0;
    posted.length = 0;
    lastRuns = [];
    admin = { id: 'u1', email: 'a@msk.earth' };
  });

  it('odrzuca osoby bez uprawnien administratora', async () => {
    admin = null;
    expect((await call()).code).toBe(403);
  });

  it('pokazuje podglad bez wysylania', async () => {
    const res = await call();
    expect(res.code).toBe(200);
    expect(res.body.config.ok).toBe(true);
    expect(res.body.preview.users.map((u) => u.id)).toEqual(['UAAAAAAA1', 'UAAAAAAA2']);
    expect(res.body.preview.namesError).toBe('missing_scope');
    expect(posted).toHaveLength(0);
  });

  it('wysyla recznie tylko wybranym osobom i zapisuje przebieg', async () => {
    const res = await call({ method: 'POST', body: { action: 'send', userIds: ['UAAAAAAA2'] } });
    expect(res.code).toBe(200);
    expect(posted.map((p) => p.channel)).toEqual(['UAAAAAAA2', 'UAAAAAAA2']);
    expect(inserted[0]).toMatchObject({ trigger: 'manual', actor_email: 'a@msk.earth', status: 'ok' });
    expect(inserted[0].summary).toMatchObject({ sent: 1, tasks: 1, selected: true });
  });

  it('prosi o potwierdzenie ponownej wysylki w ciagu 10 minut', async () => {
    lastRuns = [{ started_at: new Date().toISOString(), summary: { sent: 2 } }];
    const res = await call({ method: 'POST', body: { action: 'send' } });
    expect(res.code).toBe(409);
    expect(res.body.code).toBe('recent_run');
    expect(posted).toHaveLength(0);
    const again = await call({ method: 'POST', body: { action: 'send', repeat: true } });
    expect(again.code).toBe(200);
    expect(posted).toHaveLength(4);
  });

  it('cron z sekretem wysyla wszystkim (force) i zapisuje przebieg', async () => {
    const res = await call({ auth: 'Bearer cron-secret', query: { force: '1' } });
    expect(res.code).toBe(200);
    expect(res.body.sent).toBe(2);
    expect(inserted[0]).toMatchObject({ trigger: 'cron', status: 'ok' });
  });
});
