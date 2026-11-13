import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/legal', () => import('../../lib/legal'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }), getClaims: vi.fn() }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: vi.fn() }));
vi.mock('@gymbros/crypto', () => ({ protectPhone: vi.fn(), rethrowConfigError: vi.fn() }));

const { savePreferencesAction } = await import('./profile');

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('preferencias de avisos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('manda los tres interruptores; la casilla sin tildar es false', async () => {
    expect(await savePreferencesAction({}, form({ emailEnabled: 'on', pushEnabled: 'on' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('set_notification_preferences', {
      p_email_enabled: true,
      p_push_enabled: true,
      p_motivation_enabled: false,
    });

    await savePreferencesAction({}, form({ motivationEnabled: 'on' }));
    expect(rpc).toHaveBeenLastCalledWith('set_notification_preferences', {
      p_email_enabled: false,
      p_push_enabled: false,
      p_motivation_enabled: true,
    });
  });

  it('traduce el error de la base', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'UNAUTHENTICATED' } });
    expect((await savePreferencesAction({}, form({}))).error).toBeTruthy();
  });
});
