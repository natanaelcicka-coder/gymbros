import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { saveCashAlertSettingsAction } = await import('./cash-alerts');

const GYM = '11111111-1111-4111-8111-111111111111';
const valid = { gymId: GYM, voidCount: '3', voidDays: '7', discountPercent: '30', lateDays: '7' };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('umbrales de alertas de caja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('un valor fuera de rango no llega a la base', async () => {
    const res = await saveCashAlertSettingsAction({}, form({ ...valid, discountPercent: '100' }));
    expect(res.error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('guarda los umbrales como números y traduce el error de la base', async () => {
    expect(await saveCashAlertSettingsAction({}, form({ ...valid, voidCount: '5' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('set_cash_alert_settings', {
      p_gym_id: GYM,
      p_void_count: 5,
      p_void_days: 7,
      p_discount_percent: 30,
      p_late_days: 7,
    });

    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FEATURE_NOT_IN_PLAN' } });
    const res = await saveCashAlertSettingsAction({}, form(valid));
    expect(res.error).toMatch(/plan/);
  });
});
