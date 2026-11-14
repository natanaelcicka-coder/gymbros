import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const client = { rpc: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/payment-result', () => import('../../lib/payment-result'));

const { invoiceAction, issueInvoiceAction } = await import('./billing');

const pay = (fecha: string) => {
  const data = new FormData();
  data.set('tipo', 'pago');
  data.set('invoiceId', '11111111-1111-4111-8111-111111111111');
  data.set('monto', '50.000');
  data.set('medio', 'transfer');
  data.set('fecha', fecha);
  data.set('clave', '22222222-2222-4222-8222-222222222222');
  return data;
};

const paidAt = () => client.rpc.mock.calls[0]?.[1]?.p_paid_at;

beforeEach(() => {
  vi.clearAllMocks();
  client.rpc.mockResolvedValue({ data: null, error: null });
  // 13/11/2026 a las 18:00 de Argentina.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-13T21:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('invoiceAction: fecha del pago', () => {
  it('una fecha pasada queda al mediodía de Argentina de ese día, no a las 21:00 del anterior', async () => {
    expect((await invoiceAction({}, pay('2026-11-10'))).ok).toBe('Listo.');
    expect(paidAt()).toBe('2026-11-10T15:00:00.000Z');
  });

  it('vacía es hoy, y si todavía no es mediodía usa ahora', async () => {
    await invoiceAction({}, pay(''));
    expect(paidAt()).toBe('2026-11-13T15:00:00.000Z');
    vi.clearAllMocks();
    vi.setSystemTime(new Date('2026-11-13T12:00:00Z')); // 9:00 de Argentina
    await invoiceAction({}, pay(''));
    expect(paidAt()).toBe('2026-11-13T12:00:00.000Z');
  });

  it('una fecha inválida no llega a la RPC', async () => {
    expect((await invoiceAction({}, pay('13/11/2026'))).error).toBe('Revisá los datos.');
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe('issueInvoiceAction: período que toca una cortesía', () => {
  it('sin monto no emite y explica cómo emitirla igual', async () => {
    const data = new FormData();
    data.set('gymId', '11111111-1111-4111-8111-111111111111');
    data.set('periodStart', '2026-12-01');
    data.set('periodEnd', '2026-12-31');
    data.set('dueDate', '2026-12-10');
    data.set('amount', '');
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'GYM_IN_COURTESY' } });
    expect((await issueInvoiceAction({}, data)).error).toBe(
      'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
    );
    expect(client.rpc).toHaveBeenCalledWith('admin_issue_saas_invoice', expect.objectContaining({ p_amount: null }));
  });
});
