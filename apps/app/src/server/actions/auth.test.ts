import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { getClaims: vi.fn(), updateUser: vi.fn(), signInWithPassword: vi.fn() };
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@gymbros/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  homeFor: () => '/inicio',
}));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: async () => [] }));

const { resetPassword, signIn } = await import('./auth');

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
