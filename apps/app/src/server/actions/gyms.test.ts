import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { createGymAction } = await import('./gyms');

const GYM = '11111111-1111-4111-8111-111111111111';
const fail = (code: string) => ({ data: null, error: { code: 'P0001', message: code } });

function form(promoCode?: string) {
  const data = new FormData();
  data.set('name', 'Gym Ñandú');
  data.set('slug', 'nandu');
  data.set('branchName', 'Central');
  if (promoCode !== undefined) data.set('promoCode', promoCode);
  return data;
}

function answer(responses: Record<string, unknown>) {
  rpc.mockImplementation(async (name: string) => responses[name] ?? { data: null, error: null });
}

describe('createGymAction con código de promoción', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sin código crea el gimnasio y no toca promociones', async () => {
    answer({ create_gym: { data: GYM, error: null } });
    await expect(createGymAction({}, form(''))).rejects.toThrow('redirect:/panel/nandu');
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['create_gym']);
  });

  it('con un código válido lo normaliza, crea el gimnasio y lo canjea', async () => {
    answer({
      check_promo_code: { data: { valid: true, reason: null }, error: null },
      create_gym: { data: GYM, error: null },
      redeem_promo_code: { data: { kind: 'free_days' }, error: null },
    });
    await expect(createGymAction({}, form('  max-30 '))).rejects.toThrow('redirect:/panel/nandu');
    expect(rpc.mock.calls).toEqual([
      ['check_promo_code', { p_code: 'MAX-30' }],
      ['create_gym', { p_name: 'Gym Ñandú', p_slug: 'nandu', p_branch_name: 'Central' }],
      ['redeem_promo_code', { p_gym_id: GYM, p_code: 'MAX-30' }],
    ]);
  });

  it.each([
    ['not_found', 'No encontramos ese código. Revisá que esté bien escrito.'],
    ['expired', 'Ese código ya venció.'],
    ['exhausted', 'Ese código ya se usó todas las veces posibles.'],
  ])('un código %s no crea el gimnasio', async (reason, message) => {
    answer({ check_promo_code: { data: { valid: false, reason }, error: null } });
    expect(await createGymAction({}, form('MAX-30'))).toEqual({
      error: message,
      // Lo que escribió vuelve al formulario (React lo vacía al terminar la acción).
      values: { name: 'Gym Ñandú', branchName: 'Central', promoCode: 'MAX-30' },
    });
    expect(rpc).not.toHaveBeenCalledWith('create_gym', expect.anything());
  });

  it('un código mal escrito ni llega a la base', async () => {
    const result = await createGymAction({}, form('ab'));
    expect(result.error).toBe('Revisá el código: tiene de 4 a 32 letras, números o guiones.');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('si el canje falla, el gimnasio queda creado y va a Plan GymBrOS con el código y el motivo', async () => {
    answer({
      check_promo_code: { data: { valid: true, reason: null }, error: null },
      create_gym: { data: GYM, error: null },
      // Los PROMO_* vuelven como { error } para que cuenten en el tope de intentos.
      redeem_promo_code: { data: { error: 'PROMO_EXHAUSTED' }, error: null },
    });
    await expect(createGymAction({}, form('MAX-30'))).rejects.toThrow(
      'redirect:/panel/nandu/plan-gymbros?promo=error&codigo=MAX-30&motivo=PROMO_EXHAUSTED',
    );
  });

  it('si el canje tira una excepción, también va a reintentar', async () => {
    answer({
      check_promo_code: { data: { valid: true, reason: null }, error: null },
      create_gym: { data: GYM, error: null },
      redeem_promo_code: fail('RATE_LIMITED'),
    });
    await expect(createGymAction({}, form('MAX-30'))).rejects.toThrow(
      'redirect:/panel/nandu/plan-gymbros?promo=error&codigo=MAX-30&motivo=RATE_LIMITED',
    );
  });

  it('si create_gym falla no intenta canjear', async () => {
    answer({
      check_promo_code: { data: { valid: true, reason: null }, error: null },
      create_gym: fail('SLUG_TAKEN'),
    });
    expect((await createGymAction({}, form('MAX-30'))).error).toBe('Esa dirección ya está en uso. Probá con otra.');
    expect(rpc).not.toHaveBeenCalledWith('redeem_promo_code', expect.anything());
  });
});
