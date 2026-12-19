import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

const { adjustInvoiceAction, cancelMembershipAction, grantFreePassAction, pauseMembershipAction } =
  await import('./memberships');

const [GYM, MEMBER, MS] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ gymId: GYM, slug: 'gym', memberId: MEMBER, membershipId: MS, ...fields })) {
    data.set(key, value);
  }
  return data;
};

describe('pase libre', () => {
  beforeEach(() => vi.clearAllMocks());

  it('valida los meses antes de ir a la base', async () => {
    expect((await grantFreePassAction({}, form({ from: '2026-12-01', months: '25' }))).error).toMatch(/de 1 a 24/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('llama a grant_free_pass y explica qué hacer si hay un mes pago', async () => {
    rpc.mockResolvedValue({ data: '2027-06-01', error: null });
    expect(await grantFreePassAction({}, form({ from: '2026-12-01', months: '6' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('grant_free_pass', {
      p_gym_id: GYM,
      p_membership_id: MS,
      p_from: '2026-12-01',
      p_months: 6,
    });

    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVOICE_HAS_PAYMENTS' } });
    expect((await grantFreePassAction({}, form({ from: '2026-12-01', months: '6' }))).error).toMatch(/arranque después/);
  });
});

describe('baja', () => {
  beforeEach(() => vi.clearAllMocks());

  it('si ya pagó una cuota desde esa fecha, explica que la baja va después', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVOICE_HAS_PAYMENTS' } });
    const state = await cancelMembershipAction({}, form({ effectiveDate: '2026-12-01', reason: 'Se muda' }));
    expect(state.error).toMatch(/baja posterior/);
    expect(rpc).toHaveBeenCalledWith('cancel_membership', {
      p_gym_id: GYM,
      p_membership_id: MS,
      p_effective_date: '2026-12-01',
      p_reason: 'cifrado:staff_text:Se muda',
    });
  });
});

describe('pausa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('si ya hay una pausa programada, pide reanudar antes de pausar de nuevo', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    const state = await pauseMembershipAction({}, form({ from: '2026-12-01', until: '2026-12-31' }));
    expect(state.error).toMatch(/Reanudá el plan/);
    expect(rpc).toHaveBeenCalledWith('pause_membership', {
      p_gym_id: GYM,
      p_membership_id: MS,
      p_from: '2026-12-01',
      p_until: '2026-12-31',
    });
  });

  it('si hay una cuota pagada a mano en esas fechas, no manda a anular el pago', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVOICE_HAS_PAYMENTS' } });
    const state = await pauseMembershipAction({}, form({ from: '2026-12-01', until: '2026-12-31' }));
    expect(state.error).toMatch(/arranque después/);
  });
});

describe('ajuste de cuota', () => {
  beforeEach(() => vi.clearAllMocks());

  it('el motivo viaja cifrado y el descuento con signo negativo', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const INV = crypto.randomUUID();
    const state = await adjustInvoiceAction(
      {},
      form({ invoiceId: INV, kind: 'discount', amount: '1.000', reason: ' Promo de verano ' }),
    );
    expect(state).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('add_invoice_adjustment', {
      p_gym_id: GYM,
      p_invoice_id: INV,
      p_kind: 'discount',
      p_amount: '-1000.00',
      p_reason: 'cifrado:staff_text:Promo de verano',
    });
  });

  it('sin motivo no va a la base', async () => {
    const state = await adjustInvoiceAction(
      {},
      form({ invoiceId: crypto.randomUUID(), kind: 'discount', amount: '10', reason: ' ' }),
    );
    expect(state.error).toMatch(/motivo/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
