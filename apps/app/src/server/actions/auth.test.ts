import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  getClaims: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signOut: vi.fn(),
};
const rpc = vi.fn();
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@gymbros/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  homeFor: () => '/inicio',
}));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/legal', () => import('../../lib/legal'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth, rpc }) }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: async () => [] }));

const { forgotPassword, resetPassword, signIn, signOut, signOutEverywhere, signUp } = await import('./auth');

const now = () => Math.floor(Date.now() / 1000);
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const withAmr = (amr: unknown) => auth.getClaims.mockResolvedValue({ data: { claims: { amr } }, error: null });
const reset = () => resetPassword({}, form({ password: 'una-clave-larga-123' }));
const RECOVERY_REQUIRED = { error: 'Por seguridad, pedí un link nuevo desde "Olvidé mi contraseña".' };

describe('resetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.updateUser.mockResolvedValue({ error: null });
  });

  it('con un link de recuperación reciente cambia la contraseña', async () => {
    withAmr([{ method: 'recovery', timestamp: now() - 60 }]);
    await expect(reset()).rejects.toThrow('redirect:/inicio');
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'una-clave-larga-123' });
  });

  it('acepta otp reciente aunque después haya pasado por el segundo factor', async () => {
    withAmr([
      { method: 'totp', timestamp: now() - 10 },
      { method: 'otp', timestamp: now() - 120 },
    ]);
    await expect(reset()).rejects.toThrow('redirect:/inicio');
    expect(auth.updateUser).toHaveBeenCalled();
  });

  it('rechaza un link de recuperación de hace más de 15 minutos', async () => {
    withAmr([{ method: 'recovery', timestamp: now() - 16 * 60 }]);
    expect(await reset()).toEqual(RECOVERY_REQUIRED);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('rechaza una sesión abierta solo con contraseña', async () => {
    withAmr([{ method: 'password', timestamp: now() - 5 }]);
    expect(await reset()).toEqual(RECOVERY_REQUIRED);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('rechaza si no hay amr o no hay sesión', async () => {
    withAmr(undefined);
    expect(await reset()).toEqual(RECOVERY_REQUIRED);
    withAmr(['recovery']); // formato sin fecha: no se puede saber si es reciente
    expect(await reset()).toEqual(RECOVERY_REQUIRED);
    auth.getClaims.mockResolvedValue({ data: null, error: new Error('sin sesión') });
    expect(await reset()).toEqual(RECOVERY_REQUIRED);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('si repite la contraseña que ya tenía no dice que el link venció', async () => {
    withAmr([{ method: 'otp', timestamp: now() - 60 }]);
    auth.updateUser.mockResolvedValue({ error: { code: 'same_password', status: 422 } });
    await expect(reset()).rejects.toThrow('redirect:/inicio');
  });

  it('una contraseña que Auth rechaza por débil lo dice; cualquier otro error sigue siendo link vencido', async () => {
    withAmr([{ method: 'otp', timestamp: now() - 60 }]);
    auth.updateUser.mockResolvedValue({ error: { code: 'weak_password', status: 422 } });
    expect(await reset()).toEqual({
      error: 'Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.',
    });
    auth.updateUser.mockResolvedValue({ error: { code: 'session_not_found', status: 403 } });
    expect(await reset()).toEqual({ error: 'El link venció. Pedí uno nuevo desde "Olvidé mi contraseña".' });
  });

  it('después de guardar vuelve a next solo si es una ruta interna', async () => {
    withAmr([{ method: 'otp', timestamp: now() - 60 }]);
    const withNext = (next: string) => resetPassword({}, form({ password: 'una-clave-larga-123', next }));
    await expect(withNext('/g/mi-gym')).rejects.toThrow('redirect:/g/mi-gym');
    await expect(withNext('//otro.com')).rejects.toThrow('redirect:/inicio');
  });
});

describe('forgotPassword', () => {
  const redirectTo = () => auth.resetPasswordForEmail.mock.calls.at(-1)![1].redirectTo;

  it('el link vuelve a /auth/confirm con next interno, o con /auth/reset si no hay', async () => {
    await forgotPassword({}, form({ email: 'ana@gym.com' }));
    expect(redirectTo()).toMatch(/\/auth\/confirm\?next=%2Fauth%2Freset$/);
    await forgotPassword({}, form({ email: 'ana@gym.com', next: '/g/mi-gym' }));
    expect(redirectTo()).toMatch(/\/auth\/confirm\?next=%2Fg%2Fmi-gym$/);
    await forgotPassword({}, form({ email: 'ana@gym.com', next: 'https://otro.com' }));
    expect(redirectTo()).toMatch(/\/auth\/confirm\?next=%2Fauth%2Freset$/);
  });
});

describe('signIn', () => {
  const login = () => signIn({}, form({ email: 'socio@example.com', password: 'una-clave-larga-123' }));

  it('con 429 avisa que espere en vez de decir que la contraseña está mal', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 429 } });
    expect(await login()).toEqual({ error: 'Demasiados intentos. Esperá un momento y probá de nuevo.' });
  });

  it('cualquier otro error sigue siendo genérico', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 400 } });
    expect(await login()).toEqual({ error: 'Email o contraseña incorrectos.' });
  });
});

describe('signUp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.signUp.mockResolvedValue({ error: null });
  });
  const fields = { email: 'ana@gym.com', password: 'una-clave-larga-123', next: '/panel/nuevo' };

  it('sin aceptar los términos no crea la cuenta', async () => {
    expect(await signUp({}, form(fields))).toEqual({
      error: 'Para crear la cuenta tenés que aceptar los términos y la política de privacidad.',
    });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('con los términos aceptados guarda las versiones en la cuenta', async () => {
    expect(await signUp({}, form({ ...fields, acceptTerms: 'on' }))).toHaveProperty('notice');
    const options = auth.signUp.mock.calls[0]![0].options;
    expect(options.data).toMatchObject({
      intent: 'owner',
      terms_version: expect.any(String),
      privacy_version: expect.any(String),
    });
  });

  const create = () => signUp({}, form({ ...fields, acceptTerms: 'on' }));

  it('con 429 avisa que espere: no dice que mandó un link', async () => {
    auth.signUp.mockResolvedValue({ error: { status: 429, code: 'over_email_send_rate_limit' } });
    expect(await create()).toEqual({ error: 'Demasiados intentos. Esperá un momento y probá de nuevo.' });
  });

  it('si Auth falla dice que no se pudo, sin revelar si el email existe', async () => {
    auth.signUp.mockResolvedValue({ error: { status: 500 } });
    expect(await create()).toEqual({ error: 'No pudimos crear la cuenta. Probá de nuevo en unos minutos.' });
  });

  it('una contraseña que Auth rechaza por débil lo dice', async () => {
    auth.signUp.mockResolvedValue({ error: { status: 422, code: 'weak_password' } });
    expect(await create()).toEqual({
      error: 'Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.',
    });
  });

  it('si el email ya tiene cuenta (422) muestra el mismo aviso que un alta nueva', async () => {
    auth.signUp.mockResolvedValue({ error: { status: 422, code: 'user_already_exists' } });
    expect(await create()).toEqual({ notice: 'Si el email es nuevo, te mandamos un link para confirmar la cuenta.' });
  });
});

describe('cerrar sesión', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.signOut.mockResolvedValue({ error: null });
  });

  it('el botón de siempre cierra solo este dispositivo; el de /perfil, todos', async () => {
    await expect(signOut()).rejects.toThrow('redirect:/login');
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' });
    expect(rpc).not.toHaveBeenCalled();

    await expect(signOutEverywhere()).rejects.toThrow('redirect:/login');
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'global' });
  });

  it('borra la suscripción push de este navegador antes de cerrar la sesión', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
    await expect(signOut(form({ pushEndpoint: endpoint }))).rejects.toThrow('redirect:/login');
    expect(rpc).toHaveBeenCalledWith('delete_my_push_subscription', { p_endpoint: endpoint });
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]!);

  });

  it('en todos los dispositivos borra todas las suscripciones de la cuenta, haya o no push en este navegador', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(
      signOutEverywhere(form({ pushEndpoint: 'https://fcm.googleapis.com/fcm/send/abc' })),
    ).rejects.toThrow('redirect:/login');
    expect(rpc).toHaveBeenCalledWith('delete_my_push_subscriptions');
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]!);

    await expect(signOutEverywhere()).rejects.toThrow('redirect:/login');
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).not.toHaveBeenCalledWith('delete_my_push_subscription', expect.anything());
  });

  it('un endpoint inválido no llega a la base y la sesión se cierra igual', async () => {
    await expect(signOut(form({ pushEndpoint: 'http://inseguro' }))).rejects.toThrow('redirect:/login');
    expect(rpc).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('si borrar la suscripción falla, la sesión se cierra igual', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'INVALID_INPUT' } });
    await expect(signOut(form({ pushEndpoint: 'https://fcm.googleapis.com/fcm/send/abc' }))).rejects.toThrow(
      'redirect:/login',
    );
    rpc.mockRejectedValueOnce(new Error('sin red'));
    await expect(signOut(form({ pushEndpoint: 'https://fcm.googleapis.com/fcm/send/abc' }))).rejects.toThrow(
      'redirect:/login',
    );
    expect(auth.signOut).toHaveBeenCalledTimes(2);
  });
});
