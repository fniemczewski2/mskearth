import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';

vi.stubEnv('SURVEY_LINK_SECRET', 'test-secret-0123456789-0123456789');

const { createManageToken, manageLink, verifyManageToken } = await import('../_lib/surveyLinks.js');
const { selectDueReminders, templateVars } = await import('../_lib/surveyEmail.js');

const ID = '0f8b7c1e-4a2d-4c3b-9e1f-123456789abc';

describe('linki do zmiany rezerwacji', () => {
  it('weryfikuje wlasny token i odrzuca zmieniony', () => {
    const token = createManageToken(ID);
    expect(verifyManageToken(token)).toBe(ID);
    expect(verifyManageToken(`${ID}.${'x'.repeat(32)}`)).toBeNull();
    expect(verifyManageToken(token.replace(ID.slice(0, 4), 'aaaa'))).toBeNull();
    expect(verifyManageToken('cokolwiek')).toBeNull();
  });

  it('umieszcza token we fragmencie adresu', () => {
    expect(manageLink('abc', ID)).toMatch(/^https:\/\/msk\.earth\/pl\/ankieta\/abc\/rezerwacja#t=/);
  });
});

describe('selectDueReminders', () => {
  const now = DateTime.fromISO('2026-12-01T08:00', { zone: 'Europe/Warsaw' });
  const reminders = [
    { key: 'r1', enabled: true, daysBefore: 1 },
    { key: 'r7', enabled: true, daysBefore: 7 },
  ];
  const item = (over) => ({
    bookingId: 'b1',
    createdAt: '2026-11-01T10:00:00Z',
    slot: { date: '2026-12-02', start: '12:00' },
    reminders,
    sentKeys: new Set(),
    ...over,
  });

  it('wysyla najblizsze terminowi, a starsze nalezne pomija', () => {
    const { send, skip } = selectDueReminders([item()], now);
    expect(send.map((x) => x.reminder.key)).toEqual(['r1']);
    expect(skip.map((x) => x.reminder.key)).toEqual(['r7']);
  });

  it('nie wysyla przed dniem przypomnienia ani po rozpoczeciu terminu', () => {
    expect(
      selectDueReminders(
        [item({ slot: { date: '2026-12-05', start: '12:00' }, reminders: [reminders[0]] })],
        now
      ).send
    ).toEqual([]);
    expect(selectDueReminders([item({ slot: { date: '2026-12-01', start: '07:00' } })], now).send).toEqual(
      []
    );
  });

  it('pomija przypomnienie, ktorego dzien minal przed zapisem, i juz wyslane', () => {
    const late = item({ createdAt: '2026-11-30T20:00:00Z' });
    expect(selectDueReminders([late], now).send.map((x) => x.reminder.key)).toEqual(['r1']);
    expect(selectDueReminders([late], now).skip).toEqual([]);
    expect(selectDueReminders([item({ sentKeys: new Set(['r1', 'r7']) })], now).send).toEqual([]);
  });
});

describe('templateVars', () => {
  it('formatuje terminy bez polpauz', () => {
    const group = {
      manageId: ID,
      name: 'Ola',
      survey: { title: 'Warsztaty', slug: 'abc' },
      slots: [
        { date: '2026-12-02', start: '12:00', end: '13:00' },
        { date: '2026-12-03', start: '09:00', end: '10:00' },
      ],
    };
    const vars = templateVars(group, group.slots[1]);
    expect(vars.godzina).toBe('09:00-10:00');
    expect(vars.terminy.split('\n')).toHaveLength(2);
    expect(vars.terminy).toMatch(/^- .*2026, 12:00-13:00/);
    expect(vars.link).toContain('#t=');
  });
});
