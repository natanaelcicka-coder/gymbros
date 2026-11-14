import { beforeEach, describe, expect, it, vi } from 'vitest';

const probe = { passkey: { verifyAuthentication: vi.fn() }, signOut: vi.fn() };
const createProbe = vi.fn(() => ({ auth: probe }));
vi.mock('@supabase/supabase-js', () => ({ createClient: createProbe }));
vi.mock('server-only', () => ({}));

const { reauthenticate } = await import('./reauth');

const ME = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const mfa = { listFactors: vi.fn(), challengeAndVerify: vi.fn() };
const getClaims = vi.fn();
const supabase = { auth: { getClaims, mfa } } as unknown as Parameters<typeof reauthenticate>[0];

// 32 bytes de hash del sitio + 1 de banderas + 4 de contador.
const authenticatorData = (flags: number) =>
  Buffer.concat([Buffer.alloc(32), Buffer.from([flags]), Buffer.alloc(4)]).toString('base64url');
const proof = (flags = 0x05) =>
  JSON.stringify({
    challengeId: '11111111-1111-4111-8111-111111111111',
    credential: {
      id: 'dGVzdC1jcmVk',
      rawId: 'dGVzdC1jcmVk',
      type: 'public-key',
      response: {
        clientDataJSON: 'eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0',
        authenticatorData: authenticatorData(flags),
        signature: 'MEUC_-8',
      },
      clientExtensionResults: {},
    },
  });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const signedInAs = (id: string | null) =>
  probe.passkey.verifyAuthentication.mockResolvedValue({
    data: id ? { user: { id }, session: { access_token: 'x' } } : null,
    error: id ? null : { code: 'webauthn_verification_failed' },
  });

beforeEach(() => {
  vi.clearAllMocks();
  getClaims.mockResolvedValue({ data: { claims: { sub: ME } } });
  probe.signOut.mockResolvedValue({ error: null });
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  mfa.challengeAndVerify.mockResolvedValue({ error: null });
});

describe('reauthenticate con llave de acceso', () => {
  it('acepta una llave de la propia cuenta y cierra la sesión de prueba', async () => {
    signedInAs(ME);
    expect(await reauthenticate(supabase, form({ llave: proof(), codigo: '' }))).toBeNull();
    // Cliente aparte, sin cookies: la sesión aal2 de la Admin no se toca.
    expect((createProbe.mock.calls[0] as unknown[] | undefined)?.[2]).toEqual({
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    expect(probe.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled();
  });

  it('rechaza una llave de otra cuenta, aunque la firma valga, y también cierra esa sesión', async () => {
    signedInAs(OTHER);
    expect(await reauthenticate(supabase, form({ llave: proof() }))).toMatch(/llave de acceso/);
    expect(probe.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('rechaza una firma sin PIN ni huella (bit UV) sin preguntarle a Auth', async () => {
    expect(await reauthenticate(supabase, form({ llave: proof(0x01) }))).toMatch(/llave de acceso/);
    expect(probe.passkey.verifyAuthentication).not.toHaveBeenCalled();
  });

  it('rechaza lo que no es una respuesta de WebAuthn o es enorme', async () => {
    expect(await reauthenticate(supabase, form({ llave: '{no es json' }))).toMatch(/llave de acceso/);
    expect(await reauthenticate(supabase, form({ llave: JSON.stringify({ challengeId: 'x' }) }))).toMatch(
      /llave de acceso/,
    );
    expect(await reauthenticate(supabase, form({ llave: ' '.repeat(20_000) + proof() }))).toMatch(/llave de acceso/);
    expect(probe.passkey.verifyAuthentication).not.toHaveBeenCalled();
  });

  it('rechaza si Auth no reconoce la llave, y si no hay sesión de la que comparar', async () => {
    signedInAs(null);
    expect(await reauthenticate(supabase, form({ llave: proof() }))).toMatch(/llave de acceso/);
    expect(probe.signOut).not.toHaveBeenCalled();

    signedInAs(ME);
    getClaims.mockResolvedValue({ data: null });
    expect(await reauthenticate(supabase, form({ llave: proof() }))).toMatch(/llave de acceso/);
  });

  it('si cerrar la sesión de prueba falla, igual responde', async () => {
    signedInAs(ME);
    probe.signOut.mockRejectedValue(new Error('red'));
    expect(await reauthenticate(supabase, form({ llave: proof() }))).toBeNull();
  });
});

describe('reauthenticate con código', () => {
  it('sin llave valida el código y lo verifica contra el segundo factor', async () => {
    expect(await reauthenticate(supabase, form({ codigo: '12345' }))).toMatch(/6 números/);
    expect(await reauthenticate(supabase, form({}))).toMatch(/6 números/);
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled();

    expect(await reauthenticate(supabase, form({ codigo: '123456', llave: '' }))).toBeNull();
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
    expect(probe.passkey.verifyAuthentication).not.toHaveBeenCalled();
  });
});
