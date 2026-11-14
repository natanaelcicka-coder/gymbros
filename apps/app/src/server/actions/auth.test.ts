import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  getClaims: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  passkey: { list: vi.fn(), delete: vi.fn() },
};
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
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: async () => [] }));

const { forgotPassword, resetPassword, signIn, signUp } = await import('./auth');

const now = () => Math.floor(Date.now() / 1000);
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const withAmr = (amr: unknown) => auth.getClaims.mockResolvedValue({ data: { claims: { amr } }, error: null });
const reset = () => resetPassword({}, form({ password: 'una-clave-larga-123' }));
const RECOVERY_REQUIRED = { error: 'Por seguridad, pedí un link nuevo desde "Olvidé mi contraseña".' };
const PASSKEYS_PENDING = 'redirect:/perfil?llaves=pendientes';

describe('resetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.updateUser.mockResolvedValue({ error: null });
    auth.passkey.list.mockResolvedValue({ data: [], error: null });
    auth.passkey.delete.mockResolvedValue({ data: null, error: null });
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
    expect(auth.passkey.list).not.toHaveBeenCalled();
  });

  describe('llaves de acceso', () => {
    beforeEach(() => withAmr([{ method: 'recovery', timestamp: now() - 60 }]));

    it('después de cambiar la contraseña borra todas las llaves de la cuenta', async () => {
      auth.passkey.list.mockResolvedValue({ data: [{ id: 'llave-1' }, { id: 'llave-2' }], error: null });
      await expect(reset()).rejects.toThrow('redirect:/inicio');
      expect(auth.passkey.delete.mock.calls).toEqual([[{ passkeyId: 'llave-1' }], [{ passkeyId: 'llave-2' }]]);
      expect(auth.updateUser.mock.invocationCallOrder[0]).toBeLessThan(auth.passkey.list.mock.invocationCallOrder[0]!);
    });

    it('también las borra si repitió la contraseña que ya tenía', async () => {
      auth.updateUser.mockResolvedValue({ error: { code: 'same_password', status: 422 } });
      auth.passkey.list.mockResolvedValue({ data: [{ id: 'llave-1' }], error: null });
      await expect(reset()).rejects.toThrow('redirect:/inicio');
      expect(auth.passkey.delete).toHaveBeenCalledWith({ passkeyId: 'llave-1' });
    });

    it('si no puede listarlas o borrar alguna sigue a /perfil, que lo avisa: la contraseña ya cambió', async () => {
      auth.passkey.list.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', status: 500 } });
      await expect(reset()).rejects.toThrow(new Error(PASSKEYS_PENDING));

      auth.passkey.list.mockResolvedValue({ data: [{ id: 'llave-1' }, { id: 'llave-2' }], error: null });
      auth.passkey.delete.mockResolvedValueOnce({ data: null, error: { code: 'insufficient_aal', status: 403 } });
      await expect(reset()).rejects.toThrow(new Error(PASSKEYS_PENDING));
      expect(auth.passkey.delete).toHaveBeenCalledTimes(2); // una falla no frena el borrado de las demás

      auth.passkey.list.mockRejectedValue(new Error('fetch failed'));
      await expect(reset()).rejects.toThrow(new Error(PASSKEYS_PENDING));
      expect(auth.updateUser).toHaveBeenCalledTimes(3);
    });

    it('el aviso de /perfil conserva next solo si es una ruta interna', async () => {
      auth.passkey.list.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', status: 500 } });
      const withNext = (next: string) => resetPassword({}, form({ password: 'una-clave-larga-123', next }));
      await expect(withNext('/i/abc?x=1')).rejects.toThrow(new Error(`${PASSKEYS_PENDING}&next=%2Fi%2Fabc%3Fx%3D1`));
      await expect(withNext('//otro.com')).rejects.toThrow(new Error(PASSKEYS_PENDING));
    });

    it('con las llaves desactivadas en el proyecto no hay nada que borrar y sigue', async () => {
      auth.passkey.list.mockResolvedValue({ data: null, error: { code: 'passkey_disabled', status: 404 } });
      await expect(reset()).rejects.toThrow('redirect:/inicio');
      expect(auth.passkey.delete).not.toHaveBeenCalled();
    });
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
