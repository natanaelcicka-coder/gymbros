import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const client = { rpc: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/payment-result', () => import('../../lib/payment-result'));
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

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

const issue = (extra: Record<string, string> = {}) => {
  const data = new FormData();
  data.set('gymId', '11111111-1111-4111-8111-111111111111');
  data.set('periodStart', '2026-12-01');
  data.set('periodEnd', '2026-12-31');
  data.set('dueDate', '2026-12-10');
  data.set('amount', '');
  for (const [key, value] of Object.entries(extra)) data.set(key, value);
  return data;
};

/** La consulta de facturas que se pisan devuelve `overlaps`; la emisión, `issued`. */
const rpcs = (
  overlaps: unknown[],
  issued: { data: unknown; error: unknown } = { data: { invoice_id: 'x' }, error: null },
) =>
  client.rpc.mockImplementation(async (name: string, args) => {
    if (name === 'admin_saas_invoice_overlaps') return { data: overlaps, error: null };
    if (overlaps.length && !args.p_confirm_overlap) {
      return { data: null, error: { code: 'P0001', message: 'INVOICE_OVERLAP' } };
    }
    return issued;
  });
const issuedCalls = () => client.rpc.mock.calls.filter(([name]) => name === 'admin_issue_saas_invoice');

describe('issueInvoiceAction: facturas que se pisan', () => {
  const december = [{ period_start: '2026-12-01', period_end: '2026-12-31' }];

  it('sin confirmar no emite: avisa con las fechas de la otra y devuelve lo tipeado', async () => {
    rpcs(december);
    const state = await issueInvoiceAction({}, issue({ periodStart: '2026-12-15', periodEnd: '2027-01-14' }));
    expect(state.error).toBe(
      'Ya hay una factura de este gimnasio en esas fechas (01/12/2026 – 31/12/2026). ¿Emitirla igual?',
    );
    expect(state.overlap).toBe(true);
    expect(state.values).toMatchObject({ periodStart: '2026-12-15', periodEnd: '2027-01-14', dueDate: '2026-12-10' });
    expect(issuedCalls()[0]?.[1].p_confirm_overlap).toBe(false);
  });

  it('confirmando esas mismas fechas, emite', async () => {
    rpcs(december);
    const state = await issueInvoiceAction(
      {},
      issue({ periodStart: '2026-12-15', periodEnd: '2027-01-14', confirmOverlap: '2026-12-15_2027-01-14' }),
    );
    expect(state.ok).toBe('Factura emitida.');
    expect(issuedCalls()[0]?.[1].p_confirm_overlap).toBe(true);
    expect(issuedCalls()).toHaveLength(1);
  });

  it('una confirmación de otras fechas no sirve: vuelve a preguntar', async () => {
    rpcs(december);
    const state = await issueInvoiceAction(
      {},
      issue({ periodStart: '2026-12-15', periodEnd: '2027-01-14', confirmOverlap: '2026-11-01_2026-11-30' }),
    );
    expect(state.overlap).toBe(true);
    expect(issuedCalls()[0]?.[1].p_confirm_overlap).toBe(false);
  });

  it('con el mismo inicio que una vigente no pide confirmar: esa nunca se emite', async () => {
    rpcs([], { data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    const state = await issueInvoiceAction({}, issue({ periodEnd: '2027-01-14' }));
    expect(state.error).toBe('Ya hay una factura para ese período.');
    expect(state.overlap).toBeUndefined();
    expect(client.rpc).toHaveBeenCalledTimes(1);
  });

  it('sin otra factura en esas fechas, emite sin preguntar', async () => {
    rpcs([]);
    expect((await issueInvoiceAction({}, issue())).ok).toBe('Factura emitida.');
    expect(issuedCalls()).toHaveLength(1);
  });
});

describe('issueInvoiceAction: período que toca una cortesía', () => {
  it('sin monto no emite y explica cómo emitirla igual', async () => {
    const data = issue();
    rpcs([], { data: null, error: { code: 'P0001', message: 'GYM_IN_COURTESY' } });
    expect((await issueInvoiceAction({}, data)).error).toBe(
      'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
    );
    expect(client.rpc).toHaveBeenCalledWith('admin_issue_saas_invoice', expect.objectContaining({ p_amount: null }));
  });
});

describe('invoiceAction: anular', () => {
  const voidForm = (motivo: string) => {
    const data = new FormData();
    data.set('tipo', 'anular');
    data.set('invoiceId', '11111111-1111-4111-8111-111111111111');
    data.set('motivo', motivo);
    return data;
  };

  it('el motivo viaja cifrado', async () => {
    expect(await invoiceAction({}, voidForm(' Emitida dos veces '))).toEqual({ ok: 'Listo.' });
    expect(client.rpc).toHaveBeenCalledWith('admin_void_saas_invoice', {
      p_invoice_id: '11111111-1111-4111-8111-111111111111',
      p_reason: 'cifrado:staff_text:Emitida dos veces',
    });
  });

  it('la base no mide el cifrado: el largo se valida antes', async () => {
    expect((await invoiceAction({}, voidForm('  no  '))).error).toBe('El motivo necesita al menos 5 caracteres.');
    expect((await invoiceAction({}, voidForm('x'.repeat(301)))).error).toBe('El motivo tiene hasta 300 caracteres.');
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
