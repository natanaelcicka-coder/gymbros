import { afterEach, expect, it, vi } from 'vitest';

// Con @supabase/ssr de verdad y la red simulada: fija que el cambio de teléfono viaja con el token de la sesión que
// acaba de poner la contraseña. La base (20261209050005) rechaza el de la sesión de siempre con REAUTH_REQUIRED.
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/legal', () => import('../../lib/legal'));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: vi.fn(),
    auth: { getClaims: async () => ({ data: { claims: { sub: 'u-1', email: 'ana@gym.ar' } } }) },
  }),
  getClaims: vi.fn(),
}));
vi.mock('@gymbros/crypto', () => ({
  protectPhone: vi.fn(() => ({ encrypted: 'e', hmac: 'h', hint: '6666' })),
  rethrowConfigError: vi.fn(),
}));

const { changePhoneAction } = await import('./profile');

afterEach(() => vi.unstubAllGlobals());

it('set_my_phone sale con el token de la sesión recién verificada con contraseña', async () => {
  const calls: { url: string; authorization: string | null; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    calls.push({
      url: request.url,
      authorization: request.headers.get('authorization'),
      body: await request.json().catch(() => null),
    });
    if (request.url.includes('/auth/v1/token?grant_type=password'))
      return Response.json({
        access_token: 'token-recien-verificado',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh',
        user: { id: 'u-1', aud: 'authenticated', email: 'ana@gym.ar', app_metadata: {}, user_metadata: {} },
      });
    return Response.json(null);
  });

  const data = new FormData();
  data.set('phone', '1155556666');
  data.set('password', 'buena');
  expect(await changePhoneAction({}, data)).toEqual({ ok: true });

  const login = calls.find((call) => call.url.includes('/auth/v1/token'));
  expect(login?.body).toMatchObject({ email: 'ana@gym.ar', password: 'buena' });
  const change = calls.find((call) => call.url.endsWith('/rest/v1/rpc/set_my_phone'));
  expect(change?.authorization).toBe('Bearer token-recien-verificado');
  expect(change?.body).toEqual({ p_encrypted: 'e', p_hmac: 'h', p_hint: '6666' });
});
