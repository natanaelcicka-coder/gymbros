import { formatMoney } from '@gymbros/core';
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

// Planes no pide motivo: las tres RPC reciben siempre este.
const REASON = 'Cambio desde Planes (sin motivo)';

const form = (code: string, features: string[]) => {
  const data = new FormData();
  data.set('code', code);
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
    expect(state).toEqual({ ok: 'Funciones guardadas. La landing lo muestra en hasta un minuto.' });
    expect(client.from).toHaveBeenCalledWith('saas_features');
    expect(client.rpc.mock.calls).toEqual([
      ['admin_set_plan_feature', { p_plan_code: 'free', p_feature: 'csv_export', p_enabled: true, p_reason: REASON }],
      [
        'admin_set_plan_feature',
        { p_plan_code: 'free', p_feature: 'multi_branch', p_enabled: false, p_reason: REASON },
      ],
    ]);
    expect(landing.publishLanding).toHaveBeenCalledWith(client, { any: 'content' });
  });

  it('si la landing no se publica, las funciones quedan guardadas igual y lo dice', async () => {
    landing.publishLanding.mockRejectedValue(new Error('x'));
    const state = await saveFeaturesAction({}, form('max', []));
    expect(state.ok).toMatch(/landing no se actualizó/);
  });

  it('si no puede leer el catálogo no guarda nada y devuelve los tildes enviados', async () => {
    select.mockResolvedValue({ data: null, error: { message: 'x' } });
    const state = await saveFeaturesAction({}, form('max', ['csv_export']));
    expect(state.error).toBeTruthy();
    expect(state.features).toEqual(['csv_export']);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe('savePlanAction', () => {
  const planForm = (over: Record<string, string> = {}) => {
    const data = new FormData();
    for (const [k, v] of Object.entries({
      code: 'plus',
      price: '100.000',
      maxMembers: '599',
      maxStaff: '15',
      maxBranches: '',
      maxExports: '30',
      ...over,
    }))
      data.set(k, v);
    return data;
  };

  it('manda el tope de exportaciones por día (vacío = sin tope) y el motivo fijo', async () => {
    await savePlanAction({}, planForm());
    expect(client.rpc).toHaveBeenCalledWith('admin_update_saas_plan', {
      p_code: 'plus',
      p_max_active_members: 599,
      p_max_staff: 15,
      p_max_branches: null,
      p_max_csv_exports_per_day: 30,
      p_monthly_price: '100000.00',
      p_reason: REASON,
    });
    await savePlanAction({}, planForm({ maxExports: '' }));
    expect(client.rpc.mock.lastCall?.[1]).toMatchObject({ p_max_csv_exports_per_day: null });
  });

  it('"60.000" son sesenta mil y el mensaje repite el monto guardado', async () => {
    const state = await savePlanAction({}, planForm({ price: '60.000' }));
    expect(client.rpc.mock.lastCall?.[1]).toMatchObject({ p_monthly_price: '60000.00' });
    expect(state).toEqual({
      ok: `Plan guardado: ${formatMoney('60000.00')} por mes. La landing lo muestra en hasta un minuto.`,
    });
    expect(state.ok).toMatch(/60\.000,00/);
  });

  it('"60,000" no se adivina: da error sin llamar a la base y devuelve lo tipeado', async () => {
    const state = await savePlanAction({}, planForm({ price: '60,000' }));
    expect(state.error).toMatch(/^Precio inválido/);
    expect(state.values).toEqual({
      price: '60,000',
      maxMembers: '599',
      maxStaff: '15',
      maxBranches: '',
      maxExports: '30',
    });
    expect(client.rpc).not.toHaveBeenCalled();

    // Con el signo de pesos tampoco: mismo error, nada llega a la base.
    const withSign = await savePlanAction({}, planForm({ price: '$60.000' }));
    expect(withSign.error).toMatch(/^Precio inválido/);
    expect(withSign.values?.price).toBe('$60.000');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('un valor de más de 20 caracteres se rechaza sin devolverlo', async () => {
    const state = await savePlanAction({}, planForm({ price: '1'.repeat(21) }));
    expect(state).toEqual({ error: 'Revisá los datos.' });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe('saveBetaAction', () => {
  const betaForm = (feature: string, beta: string) => {
    const data = new FormData();
    data.set('feature', feature);
    data.set('beta', beta);
    return data;
  };

  it('manda el booleano a la base y republica la landing', async () => {
    const state = await saveBetaAction({}, betaForm('owner_report', 'true'));
    expect(state).toEqual({ ok: 'La función quedó en beta. La landing lo muestra en hasta un minuto.' });
    expect(client.rpc).toHaveBeenCalledWith('admin_set_feature_beta', {
      p_feature: 'owner_report',
      p_beta: true,
      p_reason: REASON,
    });
    expect(landing.publishLanding).toHaveBeenCalled();
  });

  it('rechaza un código raro sin llamar a la base', async () => {
    expect((await saveBetaAction({}, betaForm('Owner-Report', 'false'))).error).toBeTruthy();
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
