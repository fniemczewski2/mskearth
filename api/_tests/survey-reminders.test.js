import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('SURVEY_LINK_SECRET', 'test-secret-0123456789-0123456789');
vi.stubEnv('CRON_SECRET', 'cron-secret');

const sendMail = vi.fn();
vi.mock('../_lib/gmail.js', () => ({ sendMail: (...a) => sendMail(...a) }));

// Minimalna atrapa klienta Supabase: tylko metody uzywane przez api/survey-reminders.js.
const tables = {};
function query(table) {
  let rows = tables[table];
  let upsertRows = null;
  let deleting = false;
  const q = {
    select() {
      if (upsertRows) {
        const key = (r) => `${r.booking_id}|${r.reminder_key}`;
        const existing = new Set(tables[table].map(key));
        const fresh = upsertRows.filter((r) => !existing.has(key(r)));
        tables[table].push(...fresh);
        return Promise.resolve({ data: fresh, error: null });
      }
      return q;
    },
    gte(col, v) {
      rows = rows.filter((r) => r[col] >= v);
      return q;
    },
    lte(col, v) {
      rows = rows.filter((r) => r[col] <= v);
      return q;
    },
    in(col, values) {
      rows = rows.filter((r) => values.includes(r[col]));
      return Promise.resolve({ data: rows, error: null });
    },
    eq(col, v) {
      rows = rows.filter((r) => r[col] === v);
      if (deleting && col === 'reminder_key') {
        tables[table] = tables[table].filter((r) => !rows.includes(r));
        return Promise.resolve({ error: null });
      }
      return q;
    },
    upsert(list) {
      upsertRows = list;
      return q;
    },
    delete() {
      deleting = true;
      return q;
    },
    then(resolve) {
      return resolve({ data: rows, error: null });
    },
  };
  return q;
}
vi.mock('../_lib/supabaseAdmin.js', () => ({ getSupabaseAdmin: () => ({ from: query }) }));

const { default: handler } = await import('../survey-reminders.js');

const tomorrow = DateTime.now().setZone('Europe/Warsaw').plus({ days: 1 }).toISODate();

function call(auth = 'Bearer cron-secret') {
  const res = {
    status(c) {
      this.code = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };
  return handler({ method: 'GET', headers: { authorization: auth } }, res).then(() => res);
}

describe('/api/survey-reminders', () => {
  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue(undefined);
    tables.survey_slots = [
      { id: 's1', survey_id: 'v1', slot_date: tomorrow, start_time: '23:59:00', end_time: '23:59:59' },
    ];
    tables.surveys = [{ id: 'v1', slug: 'abc', title: 'Warsztaty', email_settings: null }];
    tables.survey_bookings = [
      {
        id: 'b1',
        slot_id: 's1',
        name: 'Ola',
        email: 'ola@example.com',
        manage_id: '0f8b7c1e-4a2d-4c3b-9e1f-123456789abc',
        created_at: '2026-01-01T10:00:00Z',
      },
    ];
    tables.survey_email_sends = [];
  });

  it('wymaga CRON_SECRET', async () => {
    expect((await call('Bearer zly')).code).toBe(401);
  });

  it('wysyla domyslne przypomnienie dzien przed i nie powtarza go', async () => {
    const first = await call();
    expect(first.body).toMatchObject({ sent: 1, failed: 0 });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'ola@example.com', subject: expect.stringContaining('Warsztaty') })
    );
    expect(sendMail.mock.calls[0][0].text).toContain('/pl/ankieta/abc/rezerwacja#t=');

    const second = await call();
    expect(second.body.sent).toBe(0);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('po bledzie wysylki zwalnia wpis, zeby ponowic nastepnego dnia', async () => {
    sendMail.mockRejectedValueOnce(new Error('gmail down'));
    const res = await call();
    expect(res.code).toBe(207);
    expect(tables.survey_email_sends).toHaveLength(0);
  });
});
