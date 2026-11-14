import { beforeEach, describe, expect, it, vi } from 'vitest';

const passkey = { startRegistration: vi.fn(), verifyRegistration: vi.fn(), update: vi.fn(), delete: vi.fn() };
const mfa = { listFactors: vi.fn(), challengeAndVerify: vi.fn() };
const requirePlatformStaff = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/guard', () => ({ requirePlatformStaff }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/server/reauth', () => import('../reauth'));

const { revalidatePath } = await import('next/cache');
const { startPasskeyAction, finishPasskeyAction, removePasskeyAction } = await import('./passkeys');

const ID = '11111111-1111-4111-8111-111111111111';
const RAW = 'webauthn credential 7f3a already registered for user';
const credential = {
  id: 'dGVzdC1jcmVk',
  rawId: 'dGVzdC1jcmVk',
  type: 'public-key',
  response: { clientDataJSON: 'eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0', attestationObject: 'o2NmbXRkbm9uZQ' },
  clientExtensionResults: {},
};
const finish = { challengeId: ID, credential, name: ' Mi compu ' };
const supabaseCalls = () => [...Object.values(passkey), ...Object.values(mfa)].flatMap((fn) => fn.mock.calls);

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformStaff.mockResolvedValue({ supabase: { auth: { passkey, mfa } } });
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  mfa.challengeAndVerify.mockResolvedValue({ error: null });
  passkey.startRegistration.mockResolvedValue({
    data: { challenge_id: ID, options: { challenge: 'abc' }, expires_at: 1 },
    error: null,
  });
  passkey.verifyRegistration.mockResolvedValue({ data: { id: ID, created_at: 'x' }, error: null });
  passkey.update.mockResolvedValue({ data: null, error: null });
  passkey.delete.mockResolvedValue({ data: null, error: null });
});

describe('llaves de acceso de la Admin', () => {
  it('sin equipo de GymBrOS o sin aal2 (el guard corta con 404) ninguna acción llega a Supabase', async () => {
    requirePlatformStaff.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;404'));
    await expect(startPasskeyAction({ codigo: '123456' })).rejects.toThrow('404');
    await expect(finishPasskeyAction(finish)).rejects.toThrow('404');
    await expect(removePasskeyAction(ID)).rejects.toThrow('404');
    expect(supabaseCalls()).toEqual([]);
  });

  it('con datos inválidos ninguna acción llega a Supabase', async () => {
    expect((await startPasskeyAction({ codigo: '12345' })).error).toMatch(/6 números/);
    expect((await startPasskeyAction(null)).error).toBeTruthy();
    expect((await finishPasskeyAction({ ...finish, challengeId: 'abc' })).error).toMatch(/No pudimos agregar/);
    expect((await finishPasskeyAction({ ...finish, name: 'a'.repeat(61) })).error).toMatch(/No pudimos agregar/);
    expect(
      (await finishPasskeyAction({ ...finish, credential: { ...credential, type: 'password' } })).error,
    ).toBeTruthy();
    expect((await removePasskeyAction('abc')).error).toMatch(/No pudimos quitar/);
    expect(supabaseCalls()).toEqual([]);
    expect(requirePlatformStaff).toHaveBeenCalledTimes(6);
  });

  it('start: con un código que no verifica no arranca el registro', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await startPasskeyAction({ codigo: '123456' })).error).toMatch(/código no es válido/);
    expect(passkey.startRegistration).not.toHaveBeenCalled();
  });

  it('start: con el código bien devuelve el desafío de Auth', async () => {
    expect(await startPasskeyAction({ codigo: '123456' })).toEqual({ challengeId: ID, options: { challenge: 'abc' } });
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
  });

  it('finish: verifica la llave, le pone el nombre recortado (o el de siempre) y refresca la pantalla', async () => {
    expect(await finishPasskeyAction(finish)).toEqual({ ok: true });
    expect(passkey.verifyRegistration).toHaveBeenCalledWith({ challengeId: ID, credential });
    expect(passkey.update).toHaveBeenCalledWith({ passkeyId: ID, friendlyName: 'Mi compu' });
    expect(revalidatePath).toHaveBeenCalledWith('/configuracion');

    await finishPasskeyAction({ ...finish, name: '   ' });
    expect(passkey.update).toHaveBeenLastCalledWith({ passkeyId: ID, friendlyName: 'Llave de acceso' });
  });

  it('remove: quita la llave y refresca la pantalla', async () => {
    expect(await removePasskeyAction(ID)).toEqual({ ok: true });
    expect(passkey.delete).toHaveBeenCalledWith({ passkeyId: ID });
    expect(revalidatePath).toHaveBeenCalledWith('/configuracion');
  });

  it('si Supabase falla: mensaje propio para los códigos conocidos, genérico para el resto, nunca el crudo', async () => {
    passkey.startRegistration.mockResolvedValue({ data: null, error: { code: 'too_many_passkeys', message: RAW } });
    expect((await startPasskeyAction({ codigo: '123456' })).error).toMatch(/máximo de llaves/);

    passkey.verifyRegistration.mockResolvedValue({ data: null, error: { code: 'raro', message: RAW } });
    expect(await finishPasskeyAction(finish)).toEqual({
      error: 'No pudimos agregar la llave de acceso. Probá de nuevo.',
    });
    expect(passkey.update).not.toHaveBeenCalled();

    passkey.delete.mockResolvedValue({ data: null, error: { code: 'raro', message: RAW } });
    expect(await removePasskeyAction(ID)).toEqual({ error: 'No pudimos quitar la llave de acceso. Probá de nuevo.' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
