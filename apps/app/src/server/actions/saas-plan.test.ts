import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { chooseSaasPlanAction, redeemPromoAction } = await import('./saas-plan');

const GYM = '11111111-1111-4111-8111-111111111111';
const fail = (code: string) => ({ data: null, error: { code: 'P0001', message: code } });

function form(fields: Record<string, string>) {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('slug', 'nandu');
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('chooseSaasPlanAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('cambia el plan y refresca todo el panel', async () => {
    rpc.mockResolvedValue({ data: { plan_code: 'estandar', status: 'active' }, error: null });
    expect(await chooseSaasPlanAction({}, form({ planCode: 'estandar' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('choose_saas_plan', { p_gym_id: GYM, p_plan_code: 'estandar' });
    expect(revalidatePath).toHaveBeenCalledWith('/panel/nandu', 'layout');
  });

  it('un plan que no alcanza devuelve el motivo en español', async () => {
    rpc.mockResolvedValue(fail('PLAN_TOO_SMALL'));
    const result = await chooseSaasPlanAction({}, form({ planCode: 'free' }));
    expect(result.error).toMatch(/^Ese plan no te alcanza/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('sin plan o con un gimnasio inválido no llama a la base', async () => {
    expect(await chooseSaasPlanAction({}, form({ planCode: '' }))).toEqual({ error: 'Elegí un plan.' });
    expect(await chooseSaasPlanAction({}, form({ gymId: 'x', planCode: 'max' }))).toEqual({ error: 'Elegí un plan.' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('redeemPromoAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('días gratis: normaliza el código y dice hasta cuándo', async () => {
    rpc.mockResolvedValue({
      data: {
        kind: 'free_days',
        plan_code: 'max',
        trial_ends_on: '2026-12-13',
        discount_percent: null,
        discount_until: null,
      },
      error: null,
    });
    const result = await redeemPromoAction({}, form({ code: ' max-30 ' }));
    expect(result).toEqual({ ok: true, message: 'Listo: tenés la prueba gratis hasta el 13/12/2026.' });
    expect(rpc).toHaveBeenCalledWith('redeem_promo_code', { p_gym_id: GYM, p_code: 'MAX-30' });
    expect(revalidatePath).toHaveBeenCalledWith('/panel/nandu', 'layout');
  });

  it('descuento: dice el porcentaje y hasta cuándo', async () => {
    rpc.mockResolvedValue({
      data: {
        kind: 'percent_off',
        plan_code: null,
        trial_ends_on: null,
        discount_percent: 20,
        discount_until: '2027-02-13',
      },
      error: null,
    });
    const result = await redeemPromoAction({}, form({ code: 'VUELTA20' }));
    expect(result.message).toBe('Listo: tenés 20 % de descuento en tus facturas hasta el 13/02/2027.');
  });

  it.each([
    ['PROMO_INVALID', 'No encontramos ese código. Revisá que esté bien escrito.'],
    ['PROMO_ALREADY_USED', 'Ya usaste ese código en este gimnasio.'],
    ['PROMO_ALREADY_ACTIVE', 'Ya tenés una promoción activa. Vas a poder usar otra cuando termine.'],
    ['PROMO_NOT_APPLICABLE', 'Ese código no se puede usar con tu plan actual.'],
  ])('%s (vuelve como { error }) se traduce sin refrescar y conserva lo escrito', async (code, message) => {
    rpc.mockResolvedValue({ data: { error: code }, error: null });
    expect(await redeemPromoAction({}, form({ code: 'max-30' }))).toEqual({ error: message, code: 'max-30' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('una excepción de la base (tope de intentos) también se traduce', async () => {
    rpc.mockResolvedValue(fail('RATE_LIMITED'));
    expect((await redeemPromoAction({}, form({ code: 'MAX-30' }))).error).toBe(
      'Demasiados intentos. Esperá un momento y probá de nuevo.',
    );
  });

  it('un código vacío o mal escrito no llega a la base', async () => {
    expect((await redeemPromoAction({}, form({ code: '' }))).error).toMatch(/^Revisá el código/);
    expect((await redeemPromoAction({}, form({ code: 'A B C D' }))).error).toMatch(/^Revisá el código/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
