import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { updateUser: vi.fn(), signOut: vi.fn() };
const mfa = { listFactors: vi.fn(), challengeAndVerify: vi.fn() };
const requirePlatformStaff = vi.fn();
const redirect = vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT;${path}`);
});
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/guard', () => ({ requirePlatformStaff }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/server/reauth', () => import('../reauth'));

const { changePasswordAction, signOutEverywhereAction } = await import('./account');

const NEW = 'una-clave-nueva-1';
const RAW = 'New password should be different from the old password.';
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const change = (fields: Record<string, string> = {}) =>
  changePasswordAction({}, form({ password: NEW, confirm: NEW, codigo: '123456', ...fields }));
const supabaseCalls = () => [...Object.values(auth), ...Object.values(mfa)].flatMap((fn) => fn.mock.calls);

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformStaff.mockResolvedValue({ supabase: { auth: { ...auth, mfa } } });
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  mfa.challengeAndVerify.mockResolvedValue({ error: null });
  auth.updateUser.mockResolvedValue({ data: {}, error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe('cuenta propia en la Admin', () => {
  it('sin equipo de GymBrOS o sin aal2 (el guard corta con 404) ninguna acción llega a Supabase', async () => {
    requirePlatformStaff.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;404'));
    await expect(change()).rejects.toThrow('404');
    await expect(signOutEverywhereAction()).rejects.toThrow('404');
    expect(supabaseCalls()).toEqual([]);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('contraseña: si no coinciden, es corta o larguísima, o el código está mal escrito, no llega a Supabase', async () => {
    expect((await change({ confirm: `${NEW}x` })).error).toBe('Las contraseñas no coinciden.');
    expect((await change({ password: 'corta', confirm: 'corta' })).error).toMatch(/al menos 10/);
    expect((await change({ password: 'a'.repeat(201), confirm: 'a'.repeat(201) })).error).toMatch(/hasta 200/);
    expect((await change({ codigo: '12345' })).error).toMatch(/6 números/);
    expect((await changePasswordAction({}, new FormData())).error).toBeTruthy();
    expect(supabaseCalls()).toEqual([]);
    expect(requirePlatformStaff).toHaveBeenCalledTimes(5);
  });

  it('contraseña: con un código que no verifica no se cambia', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await change()).error).toMatch(/código no es válido/);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('contraseña: con el código bien la cambia tal cual se escribió (sin recortar espacios)', async () => {
    expect(await change({ password: ` ${NEW} `, confirm: ` ${NEW} ` })).toEqual({ ok: true });
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: ` ${NEW} ` });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it.each([
    ['same_password', 'Esa ya es tu contraseña. Elegí otra.'],
    ['weak_password', 'Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.'],
    ['reauthentication_needed', 'Por seguridad, cerrá sesión, volvé a entrar y probá de nuevo.'],
    ['over_request_rate_limit', 'Demasiados intentos. Esperá un momento y probá de nuevo.'],
    ['raro', 'No pudimos cambiar la contraseña. Probá de nuevo con un código nuevo.'],
  ])('contraseña: si Supabase falla con %s el mensaje es amable, nunca el crudo', async (code, message) => {
    auth.updateUser.mockResolvedValue({ data: null, error: { code, message: RAW } });
    expect(await change()).toEqual({ error: message });
  });

  it('sesiones: cierra todas y manda al login', async () => {
    await expect(signOutEverywhereAction()).rejects.toThrow('NEXT_REDIRECT;/login');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
  });

  it('sesiones: si Supabase falla avisa y no manda al login como si hubiera salido', async () => {
    auth.signOut.mockResolvedValue({ error: { message: RAW } });
    expect(await signOutEverywhereAction()).toEqual({ error: 'No pudimos cerrar las sesiones. Probá de nuevo.' });
    expect(redirect).not.toHaveBeenCalled();
  });
});
