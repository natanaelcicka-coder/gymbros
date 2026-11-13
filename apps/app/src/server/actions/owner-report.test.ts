import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { saveReportFrequencyAction, saveReportSubscriptionAction } = await import('./owner-report');

const GYM = '11111111-1111-4111-8111-111111111111';

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('informe al dueño', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('una frecuencia desconocida no llega a la base', async () => {
    expect(await saveReportFrequencyAction({}, form({ gymId: GYM, frequency: 'daily' }))).toEqual({
      error: 'Revisá los datos.',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('guarda la frecuencia y traduce el error de la base', async () => {
    expect(await saveReportFrequencyAction({}, form({ gymId: GYM, frequency: 'monthly' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('set_owner_report_frequency', { p_gym_id: GYM, p_frequency: 'monthly' });

    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FEATURE_NOT_IN_PLAN' } });
    const res = await saveReportFrequencyAction({}, form({ gymId: GYM, frequency: 'off' }));
    expect(res.error).toMatch(/plan/);
  });

  it('el checkbox sin marcar da de baja', async () => {
    await saveReportSubscriptionAction({}, form({ gymId: GYM }));
    expect(rpc).toHaveBeenLastCalledWith('set_owner_report_subscription', { p_gym_id: GYM, p_enabled: false });
    await saveReportSubscriptionAction({}, form({ gymId: GYM, enabled: 'on' }));
    expect(rpc).toHaveBeenLastCalledWith('set_owner_report_subscription', { p_gym_id: GYM, p_enabled: true });
  });
});
