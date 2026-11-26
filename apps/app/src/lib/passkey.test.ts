import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPasskey, signInWithPasskey } from './passkey';

const credentials = { get: vi.fn(), create: vi.fn() };
const api = {
  startAuthentication: vi.fn(),
  verifyAuthentication: vi.fn(),
  startRegistration: vi.fn(),
  verifyRegistration: vi.fn(),
};
const passkey = api as unknown as Parameters<typeof signInWithPasskey>[0];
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
    expect((await signInWithPasskey(passkey)).error).toBeNull();
    expect(credentials.get).toHaveBeenCalledWith({ publicKey: { challenge: 'x', userVerification: 'required' } });
    expect(api.verifyAuthentication).toHaveBeenCalledWith({ challengeId: 'ch-1', credential: { id: 'cred' } });
  });

  it('si Auth no da el desafío devuelve su error sin abrir el cartel del navegador', async () => {
    api.startAuthentication.mockResolvedValue({ data: null, error: { code: 'passkey_disabled' } });
    expect(await signInWithPasskey(passkey)).toEqual({ data: null, error: { code: 'passkey_disabled' } });
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it('un navegador sin la conversión nativa no cae al camino sin PIN: avisa que no lo soporta', async () => {
    vi.stubGlobal('PublicKeyCredential', {});
    expect((await signInWithPasskey(passkey)).error).toEqual({ code: 'passkey_unsupported' });
    expect(api.startAuthentication).not.toHaveBeenCalled();
  });

  it('sin credencial no le manda nada a Auth; cerrar el cartel se propaga para que no se muestre error', async () => {
    credentials.get.mockResolvedValue(null);
    expect((await signInWithPasskey(passkey)).error).toEqual({});
    credentials.get.mockRejectedValue(new DOMException('cancelado', 'NotAllowedError'));
    await expect(signInWithPasskey(passkey)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(api.verifyAuthentication).not.toHaveBeenCalled();
  });
});

describe('registerPasskey', () => {
  it('suma PIN o huella a lo que pide Auth, sin aflojar lo demás, y devuelve la llave creada', async () => {
    expect(await registerPasskey(passkey)).toEqual({ data: { id: 'pk-1' }, error: null });
    expect(credentials.create).toHaveBeenCalledWith({
      publicKey: { challenge: 'y', authenticatorSelection: { residentKey: 'required', userVerification: 'required' } },
    });
    expect(api.verifyRegistration).toHaveBeenCalledWith({ challengeId: 'ch-2', credential: { id: 'cred' } });
  });

  it('con la sesión sin el segundo factor devuelve el error de Auth y no crea nada', async () => {
    api.startRegistration.mockResolvedValue({ data: null, error: { code: 'insufficient_aal' } });
    expect((await registerPasskey(passkey)).error).toEqual({ code: 'insufficient_aal' });
    expect(credentials.create).not.toHaveBeenCalled();
  });

  it('sin la conversión nativa avisa que el navegador no lo soporta', async () => {
    vi.stubGlobal('PublicKeyCredential', {});
    expect((await registerPasskey(passkey)).error).toEqual({ code: 'passkey_unsupported' });
  });
});
