import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@gymbros/core', () => ({ gymToday: () => '2026-11-11', toAmountString: (v: string) => v }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { previewIncreaseAction, scheduleIncreaseAction } = await import('./plans');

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
