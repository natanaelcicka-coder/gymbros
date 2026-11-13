import { describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@gymbros/core', () => ({ toAmountString: (v: string) => v }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { registerPaymentAction } = await import('./payments');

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
  it.each(['hoy', '2026-02-30', '2026-11-12T10:00'])('rechaza la fecha %s sin llamar a la base', async (paidAt) => {
    await expect(registerPaymentAction({}, form(paidAt))).resolves.toEqual({ error: 'Elegí la fecha del cobro.' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
