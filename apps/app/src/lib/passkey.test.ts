import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPasskey, signInWithPasskey } from './passkey';

const credentials = { get: vi.fn(), create: vi.fn() };
const api = {
  startAuthentication: vi.fn(),
  verifyAuthentication: vi.fn(),
  startRegistration: vi.fn(),
  verifyRegistration: vi.fn(),
};
// Los atajos de auth-js: solo para el navegador sin la conversión nativa.
const shortcuts = { signInWithPasskey: vi.fn(), registerPasskey: vi.fn() };
const auth = { ...shortcuts, passkey: api } as unknown as Parameters<typeof signInWithPasskey>[0];
const signed = { toJSON: () => ({ id: 'cred' }) };

beforeEach(() => {
  vi.clearAllMocks();
  // El navegador convierte el JSON de Auth sin tocar las opciones: acá alcanza con devolverlo.
  vi.stubGlobal('PublicKeyCredential', {
    parseRequestOptionsFromJSON: (json: object) => ({ ...json }),
    parseCreationOptionsFromJSON: (json: object) => ({ ...json }),
  });
  vi.stubGlobal('navigator', { credentials });
  api.startAuthentication.mockResolvedValue({
    data: { challenge_id: 'ch-1', options: { challenge: 'x', userVerification: 'preferred' } },
    error: null,
  });
  api.startRegistration.mockResolvedValue({
    data: {
      challenge_id: 'ch-2',
      options: { challenge: 'y', authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' } },
    },
    error: null,
  });
  api.verifyAuthentication.mockResolvedValue({ data: { session: {}, user: {} }, error: null });
  api.verifyRegistration.mockResolvedValue({ data: { id: 'pk-1' }, error: null });
  credentials.get.mockResolvedValue(signed);
  credentials.create.mockResolvedValue(signed);
});
afterEach(() => vi.unstubAllGlobals());

describe('signInWithPasskey', () => {
  it('pide PIN o huella aunque Auth mande «preferred» y verifica con el mismo desafío', async () => {
    expect((await signInWithPasskey(auth)).error).toBeNull();
    expect(credentials.get).toHaveBeenCalledWith({ publicKey: { challenge: 'x', userVerification: 'required' } });
    expect(api.verifyAuthentication).toHaveBeenCalledWith({ challengeId: 'ch-1', credential: { id: 'cred' } });
  });

  it('si Auth no da el desafío devuelve su error sin abrir el cartel del navegador', async () => {
    api.startAuthentication.mockResolvedValue({ data: null, error: { code: 'passkey_disabled' } });
    expect(await signInWithPasskey(auth)).toEqual({ data: null, error: { code: 'passkey_disabled' } });
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it('un navegador sin la conversión nativa (Safari anterior a 18.4) entra igual con el atajo de auth-js', async () => {
    vi.stubGlobal('PublicKeyCredential', {});
    shortcuts.signInWithPasskey.mockResolvedValue({ data: { session: {} }, error: null });
    expect(await signInWithPasskey(auth)).toEqual({ data: { session: {} }, error: null });
    expect(api.startAuthentication).not.toHaveBeenCalled();
  });

  it('sin credencial no le manda nada a Auth; cerrar el cartel se propaga para que no se muestre error', async () => {
    credentials.get.mockResolvedValue(null);
    expect((await signInWithPasskey(auth)).error).toEqual({});
    credentials.get.mockRejectedValue(new DOMException('cancelado', 'NotAllowedError'));
    await expect(signInWithPasskey(auth)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(api.verifyAuthentication).not.toHaveBeenCalled();
  });
});

describe('registerPasskey', () => {
  it('suma PIN o huella a lo que pide Auth, sin aflojar lo demás, y devuelve la llave creada', async () => {
    expect(await registerPasskey(auth)).toEqual({ data: { id: 'pk-1' }, error: null });
    expect(credentials.create).toHaveBeenCalledWith({
      publicKey: { challenge: 'y', authenticatorSelection: { residentKey: 'required', userVerification: 'required' } },
    });
    expect(api.verifyRegistration).toHaveBeenCalledWith({ challengeId: 'ch-2', credential: { id: 'cred' } });
  });

  it('con la sesión sin el segundo factor devuelve el error de Auth y no crea nada', async () => {
    api.startRegistration.mockResolvedValue({ data: null, error: { code: 'insufficient_aal' } });
    expect((await registerPasskey(auth)).error).toEqual({ code: 'insufficient_aal' });
    expect(credentials.create).not.toHaveBeenCalled();
  });

  it('sin la conversión nativa agrega la llave con el atajo de auth-js', async () => {
    vi.stubGlobal('PublicKeyCredential', {});
    shortcuts.registerPasskey.mockResolvedValue({ data: { id: 'pk-2' }, error: null });
    expect(await registerPasskey(auth)).toEqual({ data: { id: 'pk-2' }, error: null });
    expect(api.startRegistration).not.toHaveBeenCalled();
  });

  it('con la conversión nativa nunca usa el atajo de auth-js, que no pide PIN ni huella', async () => {
    await registerPasskey(auth);
    await signInWithPasskey(auth);
    expect(shortcuts.registerPasskey).not.toHaveBeenCalled();
    expect(shortcuts.signInWithPasskey).not.toHaveBeenCalled();
  });
});
