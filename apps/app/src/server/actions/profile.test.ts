import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const sessionAuth = { getClaims: vi.fn(), signInWithPassword: vi.fn() };
const verifierSignIn = vi.fn();
const createServerClient = vi.fn((..._args: unknown[]) => ({ auth: { signInWithPassword: verifierSignIn } }));
vi.mock('@supabase/ssr', () => ({ createServerClient }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/legal', () => import('../../lib/legal'));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, auth: sessionAuth }),
  getClaims: vi.fn(),
}));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: vi.fn() }));
// Cifrar y comparar la figura se prueba en body.test.ts; acá solo que el alta la manda y traduce su error.
const setMyBodySex = vi.fn();
vi.mock('@/server/body', () => ({ setMyBodySex }));
vi.mock('@gymbros/crypto', () => ({
  protectPhone: vi.fn(() => ({ encrypted: 'e', hmac: 'h', hint: '6666' })),
  rethrowConfigError: vi.fn(),
}));

const { changePhoneAction, completeOnboarding, savePreferencesAction } = await import('./profile');

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('alta con figura', () => {
  const base = { displayName: 'Ana', phone: '1155556666', adult: 'on', acceptTerms: 'on' };

  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    setMyBodySex.mockResolvedValue(null);
  });

  it('al socio le exige la figura antes de ir a la base y la guarda aparte del perfil', async () => {
    expect(await completeOnboarding({}, form(base))).toMatchObject({ field: 'sex' });
    expect(await completeOnboarding({}, form({ ...base, next: '/j/abc', sex: 'otro' }))).toMatchObject({
      field: 'sex',
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(setMyBodySex).not.toHaveBeenCalled();

    await completeOnboarding({}, form({ ...base, next: '/j/abc', sex: 'female' }));
    expect(rpc.mock.calls.map((call) => call[0])).toEqual(['upsert_my_profile', 'set_my_phone']);
    expect(setMyBodySex).toHaveBeenCalledWith('female');
    // El sexo no viaja a profiles.
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('female');
  });

  it('al dueño que va a crear su gimnasio no se la pide', async () => {
    await completeOnboarding({}, form({ ...base, next: '/panel/nuevo?nombre=Iron' }));
    expect(rpc.mock.calls.map((call) => call[0])).toEqual(['upsert_my_profile', 'set_my_phone']);
    expect(setMyBodySex).not.toHaveBeenCalled();
  });

  it('si guardar la figura falla devuelve el error traducido', async () => {
    setMyBodySex.mockResolvedValue({ code: 'P0001', message: 'UNAUTHENTICATED' });
    expect(await completeOnboarding({}, form({ ...base, next: '/j/abc', sex: 'male' }))).toEqual({
      error: 'Tu sesión venció. Volvé a ingresar.',
      field: 'sex',
    });
  });

  it('si la figura ya estaba elegida, el error lo dice (no el genérico "Ya existe.")', async () => {
    setMyBodySex.mockResolvedValue({ code: 'P0001', message: 'ALREADY_EXISTS' });
    expect(await completeOnboarding({}, form({ ...base, next: '/j/abc', sex: 'female' }))).toEqual({
      error: 'Tu figura ya quedó elegida y no se puede cambiar.',
      field: 'sex',
    });
  });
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
    sessionAuth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u-1', email: 'ana@gym.ar' } } });
  });

  it('verifica la contraseña con un cliente sin cookies: la sesión con 2FA no se toca', async () => {
    verifierSignIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
    expect(await changePhoneAction({}, form({ phone: '1155556666', password: 'mala' }))).toEqual({
      error: 'La contraseña no es correcta.',
    });
    expect(rpc).not.toHaveBeenCalled();

    verifierSignIn.mockResolvedValue({ error: null });
    expect(await changePhoneAction({}, form({ phone: '1155556666', password: 'buena' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_my_phone', { p_encrypted: 'e', p_hmac: 'h', p_hint: '6666' });

    expect(sessionAuth.signInWithPassword).not.toHaveBeenCalled();
    const options = createServerClient.mock.calls[0]![2] as { cookies: { getAll: () => unknown[] } };
    expect(options.cookies.getAll()).toEqual([]);
  });
});
