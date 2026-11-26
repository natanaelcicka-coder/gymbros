import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
// Lo que hay ahora en la base para el plan (planRowAction lo lee antes de activar o desactivar).
const planRow = vi.fn();
const from = () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: planRow }) }) }) });
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// gymToday es el real: el test de alta de plan mira la fecha en la zona horaria del gimnasio.
vi.mock('@gymbros/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toAmountString: (v: string) => v,
}));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc, from }) }));

const {
  createPlanAction,
  editPlanAction,
  movePlanMembersAction,
  planRowAction,
  previewIncreaseAction,
  scheduleIncreaseAction,
  setPlanPriceAction,
} = await import('./plans');

const GYM = '11111111-1111-4111-8111-111111111111';
const PLAN = '22222222-2222-4222-8222-222222222222';

function form(fields: Record<string, string>) {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('slug', 'gym');
  data.append('planIds', PLAN);
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('crear un plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: PLAN, error: null });
  });
  afterEach(() => vi.useRealTimers());

  it('el primer precio rige desde 3 meses atrás, en la fecha del gimnasio', async () => {
    // 14/11 01:00 UTC todavía es 13/11 en Buenos Aires: 3 meses antes es el 13/08.
    vi.useFakeTimers({ now: new Date('2026-11-14T01:00:00Z'), toFake: ['Date'] });
    const data = form({
      name: 'Mensual',
      periodUnit: 'month',
      periodCount: '1',
      anchor: 'start_date',
      amount: '20000',
    });

    expect(await createPlanAction({}, data)).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('create_gym_plan', expect.objectContaining({ p_valid_from: '2026-08-13' }));
  });
});

describe('aumento de precios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it('la confirmación programa lo mismo que se previsualizó', async () => {
    const preview = await previewIncreaseAction({}, form({ percent: '8,5', roundTo: '100', validFrom: '2026-12-01' }));
    expect(preview.params).toEqual({ percent: '8.5', roundTo: '100', validFrom: '2026-12-01' });

    // El formulario de confirmación reenvía params en campos ocultos (plan-forms.tsx).
    const saved = await scheduleIncreaseAction({}, form({ ...preview.params!, notify: 'on' }));
    expect(saved).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('schedule_price_increase', {
      p_gym_id: GYM,
      p_plan_ids: [PLAN],
      p_percent: 8.5,
      p_valid_from: '2026-12-01',
      p_round_to: 100,
      p_notify: true,
    });
  });

  it.each([
    ['', 'Escribí el porcentaje, por ejemplo 8.'],
    ['8%', 'Escribí el porcentaje, por ejemplo 8.'],
    ['301', 'El porcentaje va de -50 a 300.'],
  ])('porcentaje %j responde en español sin llamar a la base', async (percent, message) => {
    const result = await previewIncreaseAction({}, form({ percent, roundTo: '100', validFrom: '2026-12-01' }));
    expect(result.error).toBe(message);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('acciones de la fila de un plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    planRow.mockResolvedValue({ data: { name: 'Mensual full', description: 'Pase libre' }, error: null });
  });
  // La pestaña quedó con el nombre viejo: otra pestaña ya lo cambió a «Mensual full».
  const row = (intent: string) => form({ planId: PLAN, intent, name: 'Mensual', description: '' });

  it('borrar llama a delete_gym_plan', async () => {
    expect(await planRowAction({}, row('delete'))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('delete_gym_plan', { p_gym_id: GYM, p_plan_id: PLAN });
  });

  it('desactivar manda el nombre y la descripción de la base, no los de una pestaña vieja', async () => {
    await planRowAction({}, row('deactivate'));
    expect(rpc).toHaveBeenLastCalledWith('update_gym_plan', {
      p_gym_id: GYM,
      p_plan_id: PLAN,
      p_name: 'Mensual full',
      p_description: 'Pase libre',
      p_active: false,
    });
  });

  it('si el plan ya no existe, no llama a la base', async () => {
    planRow.mockResolvedValue({ data: null, error: null });
    expect((await planRowAction({}, row('activate'))).error).toMatch(/No encontramos ese plan/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('un plan con socios muestra cómo seguir', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'PLAN_IN_USE' } });
    expect((await planRowAction({}, row('delete'))).error).toMatch(/Desactivalo/);
  });
});

describe('pasar socios a otro plan', () => {
  const TO = '33333333-3333-4333-8333-333333333333';
  const result = (moved: number, paused = 0, cancelling = 0, duplicate = 0) => ({
    data: { moved, skipped_paused: paused, skipped_cancelling: cancelling, skipped_duplicate: duplicate },
    error: null,
  });
  beforeEach(() => vi.clearAllMocks());

  it('llama a move_plan_members y cuenta los que quedaron como estaban', async () => {
    rpc.mockResolvedValue(result(12, 1, 1));
    expect(await movePlanMembersAction({}, form({ planId: PLAN, toPlanId: TO }))).toEqual({
      message:
        'Listo: pasaste 12 socios. 2 quedaron como estaban (1 en pausa o con pase libre, 1 con baja programada).',
      allMoved: false,
    });
    expect(rpc).toHaveBeenLastCalledWith('move_plan_members', {
      p_gym_id: GYM,
      p_from_plan_id: PLAN,
      p_to_plan_id: TO,
    });
  });

  it('si pasaron todos, avisa que el plan viejo quedó libre', async () => {
    rpc.mockResolvedValue(result(1));
    expect(await movePlanMembersAction({}, form({ planId: PLAN, toPlanId: TO }))).toEqual({
      message: 'Listo: pasaste 1 socio.',
      allMoved: true,
    });
  });

  it('el que ya estaba en el destino se cuenta aparte', async () => {
    rpc.mockResolvedValue(result(0, 0, 0, 1));
    expect((await movePlanMembersAction({}, form({ planId: PLAN, toPlanId: TO }))).message).toBe(
      'No pasaste a ningún socio. 1 quedó como estaba (1 que ya estaba en ese plan).',
    );
  });

  it.each([
    ['', 'Elegí el plan nuevo.'],
    [PLAN, 'Elegí un plan distinto del actual.'],
  ])('destino %j responde sin llamar a la base', async (toPlanId, message) => {
    expect((await movePlanMembersAction({}, form({ planId: PLAN, toPlanId }))).error).toBe(message);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('traduce el error de la base', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'SAME_PLAN' } });
    expect((await movePlanMembersAction({}, form({ planId: PLAN, toPlanId: TO }))).error).toBe(
      'Elegí un plan distinto del actual.',
    );
  });
});

describe('editar un plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('manda nombre, descripción y duración a edit_gym_plan', async () => {
    const data = form({
      planId: PLAN,
      name: ' Anual ',
      description: 'Doce meses',
      periodUnit: 'month',
      periodCount: '12',
    });
    expect(await editPlanAction({}, data)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('edit_gym_plan', {
      p_gym_id: GYM,
      p_plan_id: PLAN,
      p_name: 'Anual',
      p_description: 'Doce meses',
      p_period_unit: 'month',
      p_period_count: 12,
    });
  });

  it('una duración fuera de rango no llega a la base', async () => {
    const data = form({ planId: PLAN, name: 'Anual', periodUnit: 'month', periodCount: '0' });
    expect((await editPlanAction({}, data)).error).toBe('La cantidad va de 1 a 365.');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('con socios, la base frena el cambio de duración con un mensaje claro', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'PLAN_PERIOD_IN_USE' } });
    const data = form({ planId: PLAN, name: 'Anual', periodUnit: 'month', periodCount: '1' });
    expect((await editPlanAction({}, data)).error).toMatch(/su duración no cambia/);
  });
});

describe('precio nuevo desde hoy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: 'id', error: null });
  });
  afterEach(() => vi.useRealTimers());

  it('rige desde hoy en la fecha del gimnasio', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-15T01:00:00Z'), toFake: ['Date'] });
    expect(await setPlanPriceAction({}, form({ planId: PLAN, amount: '45000' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_plan_price', {
      p_gym_id: GYM,
      p_plan_id: PLAN,
      p_amount: '45000',
      p_valid_from: '2026-11-14',
    });
  });

  it('un segundo cambio el mismo día explica por qué no se puede', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    expect((await setPlanPriceAction({}, form({ planId: PLAN, amount: '45000' }))).error).toMatch(/hoy/);
  });

  it('sin precio no llama a la base', async () => {
    expect((await setPlanPriceAction({}, form({ planId: PLAN, amount: ' ' }))).error).toBe('Escribí el precio nuevo.');
    expect(rpc).not.toHaveBeenCalled();
  });
});
