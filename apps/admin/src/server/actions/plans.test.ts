import { beforeEach, describe, expect, it, vi } from 'vitest';

const select = vi.fn();
const client = { rpc: vi.fn(), from: vi.fn(() => ({ select })) };
const landing = { readLanding: vi.fn(), publishLanding: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/server/landing', () => landing);
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));

const { saveBetaAction, saveFeaturesAction, savePlanAction } = await import('./plans');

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

describe('savePlanAction', () => {
  it('manda el tope de exportaciones por día (vacío = sin tope)', async () => {
    const data = new FormData();
    for (const [k, v] of Object.entries({
      code: 'plus',
      reason: 'ajuste de matriz',
      price: '100.000',
      maxMembers: '599',
      maxStaff: '15',
      maxBranches: '',
      maxExports: '30',
    }))
      data.set(k, v);
    await savePlanAction({}, data);
    expect(client.rpc).toHaveBeenCalledWith('admin_update_saas_plan', {
      p_code: 'plus',
      p_max_active_members: 599,
      p_max_staff: 15,
      p_max_branches: null,
      p_max_csv_exports_per_day: 30,
      p_monthly_price: '100000.00',
      p_reason: 'ajuste de matriz',
    });
    data.set('maxExports', '');
    await savePlanAction({}, data);
    expect(client.rpc.mock.lastCall?.[1]).toMatchObject({ p_max_csv_exports_per_day: null });
  });
});

describe('saveBetaAction', () => {
  const betaForm = (feature: string, beta: string, reason = 'a prueba con el grupo') => {
    const data = new FormData();
    data.set('feature', feature);
    data.set('beta', beta);
    data.set('reason', reason);
    return data;
  };

  it('manda el booleano a la base y republica la landing', async () => {
    const state = await saveBetaAction({}, betaForm('owner_report', 'true'));
    expect(state).toEqual({ ok: 'La función quedó en beta.' });
    expect(client.rpc).toHaveBeenCalledWith('admin_set_feature_beta', {
      p_feature: 'owner_report',
      p_beta: true,
      p_reason: 'a prueba con el grupo',
    });
    expect(landing.publishLanding).toHaveBeenCalled();
  });

  it('rechaza un código raro o un motivo corto sin llamar a la base', async () => {
    expect((await saveBetaAction({}, betaForm('Owner-Report', 'false'))).error).toBeTruthy();
    expect((await saveBetaAction({}, betaForm('owner_report', 'false', 'abc'))).error).toMatch(/motivo/);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
