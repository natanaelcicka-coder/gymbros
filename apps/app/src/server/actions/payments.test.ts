import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const single = vi.fn();
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// gymToday es el real: la fecha del cobro se compara con el día de hoy en la zona del gimnasio.
vi.mock('@gymbros/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toAmountString: (v: string) => v,
}));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc, from: () => query }) }));
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

const { registerPaymentAction, voidPaymentAction } = await import('./payments');

function form(paidAt: string) {
  const data = new FormData();
  data.set('gymId', '11111111-1111-4111-8111-111111111111');
  data.set('slug', 'gym');
  data.set('memberId', '22222222-2222-4222-8222-222222222222');
  data.set('amount', '1000');
  data.set('method', 'cash');
  data.set('paidAt', paidAt);
  data.set('idempotencyKey', '33333333-3333-4333-8333-333333333333');
  return data;
}

describe('registrar pago', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    single.mockResolvedValue({ data: null, error: {} });
    rpc.mockResolvedValue({ data: '44444444-4444-4444-8444-444444444444', error: null });
  });
  afterEach(() => vi.useRealTimers());

  const at = (now: string) => vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
  const paidAt = () => (rpc.mock.lastCall?.[1] as { p_paid_at: string }).p_paid_at;

  it.each(['hoy', '2026-02-30', '2026-11-12T10:00'])('rechaza la fecha %s sin llamar a la base', async (paidAt) => {
    await expect(registerPaymentAction({}, form(paidAt))).resolves.toEqual({ error: 'Elegí la fecha del cobro.' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('en un reintento muestra lo guardado y acota el comprobante al gimnasio, socio y pago', async () => {
    at('2026-11-20T18:00:00Z');
    const receipt = { amount: '850.50', method: 'transfer', paid_at: '2026-11-09T15:00:00Z' };
    single.mockResolvedValueOnce({ data: receipt });
    const data = form('2026-11-10');
    const state = await registerPaymentAction({}, data);
    expect(state).toMatchObject({ ok: true, receipt });
    expect(query.eq.mock.calls).toEqual([
      ['gym_id', data.get('gymId')],
      ['gym_member_id', data.get('memberId')],
      ['id', state.paymentId],
    ]);
  });

  it('un día anterior se guarda al mediodía de Argentina de ese día', async () => {
    at('2026-11-20T18:00:00Z');
    await expect(registerPaymentAction({}, form('2026-11-10'))).resolves.toMatchObject({ ok: true });
    expect(paidAt()).toBe('2026-11-10T15:00:00.000Z');
  });

  it('hoy antes del mediodía se guarda con la hora actual, nunca en el futuro', async () => {
    // 12:00 UTC son las 9 en Buenos Aires.
    at('2026-11-20T12:00:00Z');
    await registerPaymentAction({}, form('2026-11-20'));
    expect(paidAt()).toBe('2026-11-20T12:00:00.000Z');
  });

  it('una fecha futura se rechaza en vez de guardarse con la fecha de hoy', async () => {
    // 21/11 01:00 UTC todavía es 20/11 en Buenos Aires: el 20 vale y el 21 ya es futuro.
    at('2026-11-21T01:00:00Z');
    expect((await registerPaymentAction({}, form('2026-11-21'))).error).toMatch(/no puede ser futura/);
    expect(rpc).not.toHaveBeenCalled();
    await expect(registerPaymentAction({}, form('2026-11-20'))).resolves.toMatchObject({ ok: true });
    expect(paidAt()).toBe('2026-11-20T15:00:00.000Z');
  });
});

describe('anular pago', () => {
  beforeEach(() => vi.clearAllMocks());

  it('el motivo viaja cifrado, nunca en claro', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const data = new FormData();
    data.set('gymId', '11111111-1111-4111-8111-111111111111');
    data.set('slug', 'gym');
    data.set('memberId', '22222222-2222-4222-8222-222222222222');
    data.set('paymentId', '33333333-3333-4333-8333-333333333333');
    data.set('reason', '  Se cargó dos veces  ');
    expect(await voidPaymentAction({}, data)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('void_payment', {
      p_gym_id: '11111111-1111-4111-8111-111111111111',
      p_payment_id: '33333333-3333-4333-8333-333333333333',
      p_reason: 'cifrado:staff_text:Se cargó dos veces',
    });
  });
});
