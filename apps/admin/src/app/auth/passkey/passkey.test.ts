import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const passkey = { startAuthentication: vi.fn(), verifyAuthentication: vi.fn() };
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { passkey } }) }));
// Sin config de vitest el alias @/ no resuelve: se apunta al módulo real.
vi.mock('@/lib/errors', () => import('../../../lib/errors'));
vi.mock('server-only', () => ({}));
vi.mock('@/server/reauth', () => import('../../../server/reauth'));

const { POST: start } = await import('./start/route');
const { POST: verify } = await import('./verify/route');

const ADMIN = 'https://admin.gymbros.test';
// 32 bytes de hash del sitio + 1 de banderas + 4 de contador.
const authenticatorData = (flags: number) =>
  Buffer.concat([Buffer.alloc(32), Buffer.from([flags]), Buffer.alloc(4)]).toString('base64url');
const UP_UV = 0x05;
const body = (flags = UP_UV) => ({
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
const post = (path: string, payload?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${ADMIN}/auth/passkey/${path}`, {
    method: 'POST',
    headers: { origin: ADMIN, 'content-type': 'application/json', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload ?? {}),
  });
const RAW = 'webauthn credential 7f3a not found for user';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /auth/passkey/start', () => {
  it('devuelve el desafío de Auth, sin caché', async () => {
    const options = { challenge: 'abc', rpId: 'admin.gymbros.test' };
    passkey.startAuthentication.mockResolvedValue({
      data: { challenge_id: 'c1', options, expires_at: 1 },
      error: null,
    });
    const response = await start(post('start'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ challengeId: 'c1', options });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('si Auth falla (llaves apagadas, límite de pedidos) responde un mensaje amable, no el crudo', async () => {
    passkey.startAuthentication.mockResolvedValue({ data: null, error: { code: 'passkey_disabled', message: RAW } });
    const response = await start(post('start'));
    expect(response.status).toBe(503);
    const { error } = await response.json();
    expect(error).toMatch(/Entrá con tu email y tu contraseña/);
    expect(error).not.toContain(RAW);
  });

  it.each([{ origin: 'https://otro.com' }, { origin: 'null' }, { origin: '' }])(
    'Origin %o: 403 sin llamar a Auth',
    async (headers) => {
      expect((await start(post('start', undefined, headers))).status).toBe(403);
      expect(passkey.startAuthentication).not.toHaveBeenCalled();
    },
  );
});

describe('POST /auth/passkey/verify', () => {
  it('con la llave bien: 200 y le pasa a Auth el desafío y la credencial', async () => {
    passkey.verifyAuthentication.mockResolvedValue({ data: { session: {}, user: {} }, error: null });
    const response = await verify(post('verify', body()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(passkey.verifyAuthentication).toHaveBeenCalledWith(body());
  });

  it.each(['webauthn_credential_not_found', 'webauthn_verification_failed', 'webauthn_challenge_expired'])(
    'si Auth rechaza (%s): 401 con el mismo mensaje genérico',
    async (code) => {
      passkey.verifyAuthentication.mockResolvedValue({ data: null, error: { code, message: RAW } });
      const response = await verify(post('verify', body()));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: 'No pudimos entrar con esa llave de acceso. Probá de nuevo o entrá con tu contraseña.',
      });
    },
  );

  it('sin verificación del usuario (PIN o huella) en la firma: 401 sin llamar a Auth', async () => {
    expect((await verify(post('verify', body(0x01)))).status).toBe(401);
    expect(passkey.verifyAuthentication).not.toHaveBeenCalled();
  });

  it.each([
    ['vacío', {}],
    ['que no es JSON', '{no es json'],
    ['sin credential', { challengeId: body().challengeId }],
    ['con challengeId inválido', { ...body(), challengeId: 'abc' }],
    ['con type distinto', { ...body(), credential: { ...body().credential, type: 'password' } }],
    ['gigante', { ...body(), relleno: 'a'.repeat(20_000) }],
  ])('cuerpo %s: 400 sin llamar a Auth', async (_name, payload) => {
    expect((await verify(post('verify', payload))).status).toBe(400);
    expect(passkey.verifyAuthentication).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([{ 'content-type': 'text/plain' }, { 'content-length': '5000000' }])(
    'encabezados %o: 400 sin llamar a Auth',
    async (headers) => {
      expect((await verify(post('verify', body(), headers))).status).toBe(400);
      expect(passkey.verifyAuthentication).not.toHaveBeenCalled();
    },
  );

  it.each([{ origin: 'https://otro.com' }, { origin: 'https://admin.gymbros.test.otro.com' }, { origin: '' }])(
    'Origin %o: 403 sin llamar a Auth',
    async (headers) => {
      expect((await verify(post('verify', body(), headers))).status).toBe(403);
      expect(passkey.verifyAuthentication).not.toHaveBeenCalled();
    },
  );
});
