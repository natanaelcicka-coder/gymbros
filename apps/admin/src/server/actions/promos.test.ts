import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = { rpc: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/saas', () => import('../../lib/saas'));
vi.mock('@gymbros/crypto', () => ({
  encryptStaffText: (text: string | null) => (text?.trim() ? `cifrado:${text.trim()}` : null),
}));

const { createPromoAction, setPromoActiveAction } = await import('./promos');

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const freeDays = {
  code: ' prueba-max ',
  kind: 'free_days',
  planCode: 'max',
  freeDays: '30',
  expiresOn: '',
  maxRedemptions: '',
  note: '',
};
const percentOff = { code: 'VUELTA20', kind: 'percent_off', percentOff: '20', discountMonths: '3' };

beforeEach(() => {
  vi.clearAllMocks();
  client.rpc.mockResolvedValue({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null });
});

describe('createPromoAction', () => {
  it('días gratis: normaliza el código y manda null en los campos del otro tipo', async () => {
    const state = await createPromoAction({}, form(freeDays));
    expect(state.ok).toMatch(/PRUEBA-MAX/);
    expect(client.rpc).toHaveBeenCalledWith('admin_create_promo_code', {
      p_code: 'PRUEBA-MAX',
      p_kind: 'free_days',
      p_plan_code: 'max',
      p_free_days: 30,
      p_percent_off: null,
      p_discount_months: null,
      p_expires_on: null,
      p_max_redemptions: null,
      p_note: null,
    });
  });

  it('descuento: manda porcentaje y meses, sin plan; la nota viaja cifrada', async () => {
    await createPromoAction(
      {},
      form({ ...percentOff, planCode: 'max', maxRedemptions: '10', note: ' Feria de marzo ' }),
    );
    expect(client.rpc).toHaveBeenCalledWith(
      'admin_create_promo_code',
      expect.objectContaining({
        p_plan_code: null,
        p_free_days: null,
        p_percent_off: 20,
        p_discount_months: 3,
        p_max_redemptions: 10,
        p_note: 'cifrado:Feria de marzo',
      }),
    );
  });

  it.each([
    [{ ...freeDays, code: 'AB' }, /4 a 32/],
    [{ ...freeDays, code: '-ABCD' }, /sin guion/],
    [{ ...freeDays, kind: 'regalo' }, /qué da/],
    [{ ...freeDays, planCode: '' }, /plan que se prueba/],
    [{ ...freeDays, planCode: 'free' }, /plan que se prueba/],
    [{ ...freeDays, freeDays: '' }, /cuántos días/],
    [{ ...freeDays, freeDays: '400' }, /1 a 365/],
    [{ ...freeDays, freeDays: '1.5' }, /1 a 365/],
    [{ ...percentOff, percentOff: '0' }, /1 a 100/],
    [{ ...percentOff, percentOff: '' }, /porcentaje/],
    [{ ...percentOff, discountMonths: '25' }, /1 a 24/],
    [{ ...freeDays, maxRedemptions: '0' }, /cupo/],
    [{ ...freeDays, expiresOn: '2020-01-01' }, /ya pasó/],
    [{ ...freeDays, expiresOn: 'mañana' }, /no es válida/],
    [{ ...freeDays, note: 'x'.repeat(201) }, /200/],
  ])('rechaza %o sin llamar a la RPC', async (fields, message) => {
    const state = await createPromoAction({}, form(fields));
    expect(state.error).toMatch(message);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('código repetido: mensaje propio, sin el código crudo', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    const state = await createPromoAction({}, form({ ...percentOff, note: 'Verano' }));
    expect(state.error).toBe('Ya existe un código con ese nombre.');
    // Vuelve lo que se cargó: React vacía el formulario y, si no, habría que cargarlo todo de nuevo.
    expect(state.values).toEqual({ ...percentOff, note: 'Verano' });
  });
});

describe('setPromoActiveAction', () => {
  it('pausa con un id válido', async () => {
    const state = await setPromoActiveAction({}, form({ id: '11111111-1111-4111-8111-111111111111', active: 'false' }));
    expect(client.rpc).toHaveBeenCalledWith('admin_set_promo_code_active', {
      p_id: '11111111-1111-4111-8111-111111111111',
      p_active: false,
    });
    expect(state.ok).toBe('Código pausado.');
  });

  it('rechaza un id que no es uuid', async () => {
    const state = await setPromoActiveAction({}, form({ id: 'x', active: 'true' }));
    expect(state.error).toBe('Revisá los datos.');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('traduce NOT_FOUND', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'NOT_FOUND' } });
    const state = await setPromoActiveAction({}, form({ id: '11111111-1111-4111-8111-111111111111', active: 'true' }));
    expect(state.error).toBe('No encontramos ese código.');
  });
});
