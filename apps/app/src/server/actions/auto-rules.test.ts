import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { saveAutoRuleAction } = await import('./auto-rules');

const GYM = '11111111-1111-4111-8111-111111111111';
const valid = { gymId: GYM, rule: 'welcome', enabled: 'on', days: '7', message: '  Hola {nombre}, te esperamos.  ' };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('avisos automáticos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('un mensaje con un link no llega a la base', async () => {
    const res = await saveAutoRuleAction({}, form({ ...valid, message: 'Mirá www.promo.com' }));
    expect(res.error).toBe('No escribas links ni páginas (como algo.com), emails ni montos con $.');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('guarda la regla con el texto recortado; sin la casilla queda apagada', async () => {
    expect(await saveAutoRuleAction({}, form(valid))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('set_auto_rule', {
      p_gym_id: GYM,
      p_rule: 'welcome',
      p_enabled: true,
      p_days: 7,
      p_message: 'Hola {nombre}, te esperamos.',
    });

    const { enabled: _enabled, ...off } = valid;
    await saveAutoRuleAction({}, form(off));
    expect(rpc).toHaveBeenLastCalledWith('set_auto_rule', expect.objectContaining({ p_enabled: false }));
  });

  it('traduce el error de la base', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FEATURE_NOT_IN_PLAN' } });
    expect((await saveAutoRuleAction({}, form(valid))).error).toMatch(/plan/);
  });
});
