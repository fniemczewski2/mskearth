import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('SURVEY_LINK_SECRET', 'test-secret-0123456789-0123456789');

const rpc = vi.fn();
vi.mock('../_lib/supabaseAdmin.js', () => ({ getSupabaseAdmin: () => ({ rpc }) }));
vi.mock('../_lib/rateLimit.js', () => ({ rejectIfLimited: vi.fn().mockResolvedValue(false) }));
vi.mock('../_lib/captcha.js', () => ({ verifyCaptcha: vi.fn().mockResolvedValue(true) }));

const group = {
  manageId: '0f8b7c1e-4a2d-4c3b-9e1f-123456789abc',
  name: 'Ola',
  email: 'ola@example.com',
  survey: { slug: 'abc', title: 'Warsztaty' },
  settings: { confirmation: { enabled: true }, cancellation: { enabled: true } },
  slots: [
    { id: 's-past', date: '2020-01-01', start: '10:00', end: '11:00', past: true },
    { id: 's-next', date: '2099-01-01', start: '10:00', end: '11:00', past: false },
  ],
};
const loadGroup = vi.fn();
const sendTemplate = vi.fn().mockResolvedValue(true);
vi.mock('../_lib/surveyEmail.js', () => ({
  afterBooking: vi.fn(),
  loadGroup: (...a) => loadGroup(...a),
  sendTemplate: (...a) => sendTemplate(...a),
  templateVars: (g) => ({ terminy: g.slots.map((s) => s.id).join(',') }),
}));

const { createManageToken } = await import('../_lib/surveyLinks.js');
const { default: handler } = await import('../survey-book.js');

const SLOT = '11111111-1111-4111-8111-111111111111';
const token = createManageToken(group.manageId);

function call(body) {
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
  return handler({ method: 'POST', headers: { origin: 'https://msk.earth' }, body }, res).then(() => res);
}

describe('/api/survey-book: zmiana rezerwacji', () => {
  beforeEach(() => {
    rpc.mockReset();
    loadGroup.mockReset().mockResolvedValue(group);
    sendTemplate.mockClear();
  });

  it('odrzuca podrobiony token', async () => {
    const res = await call({ action: 'view', token: `${group.manageId}.${'x'.repeat(32)}` });
    expect(res.code).toBe(404);
    expect(loadGroup).not.toHaveBeenCalled();
  });

  it('zwraca rezerwacje i liste terminow', async () => {
    rpc.mockResolvedValue({ data: { title: 'Warsztaty', slots: [] }, error: null });
    const res = await call({ action: 'view', token });
    expect(res.code).toBe(200);
    expect(rpc).toHaveBeenCalledWith('get_survey_public', { p_slug: 'abc' });
    expect(res.body.booking.slots).toHaveLength(2);
  });

  it('zmienia terminy w jednej funkcji SQL i wysyla potwierdzenie', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const res = await call({ action: 'update', token, slotIds: [SLOT] });
    expect(res.code).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      'update_survey_booking',
      expect.objectContaining({ p_slot_ids: [SLOT] })
    );
    expect(sendTemplate).toHaveBeenCalledWith(group, group.settings.confirmation, expect.anything());
  });

  it('mapuje brak miejsc na 409', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: `slot_full:${SLOT}` } });
    const res = await call({ action: 'update', token, slotIds: [SLOT] });
    expect(res.code).toBe(409);
    expect(res.body).toMatchObject({ code: 'slot_full', slotId: SLOT });
    expect(sendTemplate).not.toHaveBeenCalled();
  });

  it('anuluje tylko przyszle terminy i wysyla potwierdzenie anulowania', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const res = await call({ action: 'cancel', token });
    expect(res.code).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      'update_survey_booking',
      expect.objectContaining({ p_slot_ids: ['s-past'] })
    );
    const [sentGroup, template, vars] = sendTemplate.mock.calls[0];
    expect(template).toBe(group.settings.cancellation);
    expect(sentGroup.slots.map((s) => s.id)).toEqual(['s-next']);
    expect(vars.terminy).toBe('s-next');
  });
});
