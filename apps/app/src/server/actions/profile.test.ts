import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const sessionAuth = { getClaims: vi.fn(), signInWithPassword: vi.fn() };
const verifierSignIn = vi.fn();
const verifierRpc = vi.fn();
const createServerClient = vi.fn((..._args: unknown[]) => ({
  rpc: verifierRpc,
  auth: { signInWithPassword: verifierSignIn },
}));
vi.mock('@supabase/ssr', () => ({ createServerClient }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/legal', () => import('../../lib/legal'));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, auth: sessionAuth }),
  getClaims: vi.fn(),
}));
const getWorkspaces = vi.fn();
vi.mock('@/server/workspaces', () => ({ getWorkspaces }));
vi.mock('@gymbros/crypto', () => ({
  protectPhone: vi.fn(() => ({ encrypted: 'e', hmac: 'h', hint: '6666' })),
  rethrowConfigError: vi.fn(),
}));

const { changePhoneAction, completeOnboarding, savePreferencesAction, updateNameAction } = await import('./profile');

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

it('el cambio de nombre no vuelve a aceptar términos ni privacidad', async () => {
  sessionAuth.getClaims.mockResolvedValueOnce({ data: { claims: { email: 'prueba@example.com' } } });
  rpc.mockResolvedValueOnce({ error: null });
  expect(await updateNameAction({}, form({ displayName: 'Nuevo' }))).toEqual({ ok: true });
  expect(rpc).toHaveBeenCalledWith('update_my_display_name', { p_display_name: 'Nuevo' });
});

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

describe('cambiar el teléfono', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    verifierRpc.mockResolvedValue({ data: null, error: null });
    sessionAuth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u-1', email: 'ana@gym.ar' } } });
  });

  it('verifica la contraseña con un cliente sin cookies: la sesión con 2FA no se toca', async () => {
    verifierSignIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
    expect(await changePhoneAction({}, form({ phone: '1155556666', password: 'mala' }))).toEqual({
      error: 'La contraseña no es correcta.',
    });
    expect(verifierRpc).not.toHaveBeenCalled();

    // El cambio viaja con la sesión que acaba de poner la contraseña: la base rechaza la de siempre (REAUTH_REQUIRED).
    verifierSignIn.mockResolvedValue({ error: null });
    expect(await changePhoneAction({}, form({ phone: '1155556666', password: 'buena' }))).toEqual({ ok: true });
    expect(verifierRpc).toHaveBeenCalledWith('set_my_phone', { p_encrypted: 'e', p_hmac: 'h', p_hint: '6666' });
    expect(rpc).not.toHaveBeenCalled();

    expect(sessionAuth.signInWithPassword).not.toHaveBeenCalled();
    const options = createServerClient.mock.calls[0]![2] as { cookies: { getAll: () => unknown[] } };
    expect(options.cookies.getAll()).toEqual([]);
  });
});

describe('onboarding', () => {
  const workspace = (hasPhone: boolean) => ({ has_profile: true, has_phone: hasPhone, staff: [], memberships: [] });
  const onboarding = (next = '') =>
    completeOnboarding({}, form({ displayName: 'Ana', phone: '1155556666', adult: 'on', acceptTerms: 'on', next }));

  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('con la cuenta completa no cambia el teléfono sin la contraseña: vuelve a su inicio', async () => {
    getWorkspaces.mockResolvedValue(workspace(true));
    await expect(onboarding()).rejects.toThrow('redirect:/inicio');
    await expect(onboarding('/panel/nuevo')).rejects.toThrow('redirect:/panel/nuevo');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('con perfil pero sin teléfono todavía lo guarda', async () => {
    getWorkspaces.mockResolvedValue(workspace(false));
    await expect(onboarding()).rejects.toThrow('redirect:/inicio');
    expect(rpc).toHaveBeenCalledWith('set_my_phone', { p_encrypted: 'e', p_hmac: 'h', p_hint: '6666' });
  });
});
