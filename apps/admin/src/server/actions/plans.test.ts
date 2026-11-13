import { beforeEach, describe, expect, it, vi } from 'vitest';

const select = vi.fn();
const client = { rpc: vi.fn(), from: vi.fn(() => ({ select })) };
const landing = { readLanding: vi.fn(), publishLanding: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/server/landing', () => landing);
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));

const { saveFeaturesAction } = await import('./plans');

const form = (code: string, features: string[]) => {
  const data = new FormData();
  data.set('code', code);
  data.set('reason', 'cambio de matriz');
  for (const feature of features) data.append('feature', feature);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  select.mockResolvedValue({ data: [{ code: 'csv_export' }, { code: 'multi_branch' }], error: null });
  client.rpc.mockResolvedValue({ data: null, error: null });
  landing.readLanding.mockResolvedValue({ any: 'content' });
  landing.publishLanding.mockResolvedValue({});
});

describe('saveFeaturesAction', () => {
  it('recorre el catálogo de la base (ignora códigos de afuera) y republica la landing', async () => {
    const state = await saveFeaturesAction({}, form('free', ['csv_export', 'reports']));
    expect(state).toEqual({ ok: 'Funciones guardadas.' });
    expect(client.from).toHaveBeenCalledWith('saas_features');
    expect(client.rpc.mock.calls).toEqual([
      [
        'admin_set_plan_feature',
        { p_plan_code: 'free', p_feature: 'csv_export', p_enabled: true, p_reason: 'cambio de matriz' },
      ],
      [
        'admin_set_plan_feature',
        { p_plan_code: 'free', p_feature: 'multi_branch', p_enabled: false, p_reason: 'cambio de matriz' },
      ],
    ]);
    expect(landing.publishLanding).toHaveBeenCalledWith(client, { any: 'content' });
  });

  it('si la landing no se publica, las funciones quedan guardadas igual y lo dice', async () => {
    landing.publishLanding.mockRejectedValue(new Error('x'));
    const state = await saveFeaturesAction({}, form('max', []));
    expect(state.ok).toMatch(/landing no se actualizó/);
  });

  it('si no puede leer el catálogo no guarda nada', async () => {
    select.mockResolvedValue({ data: null, error: { message: 'x' } });
    const state = await saveFeaturesAction({}, form('max', []));
    expect(state.error).toBeTruthy();
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
