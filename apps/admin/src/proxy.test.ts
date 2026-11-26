import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Sesión de Supabase ya verificada (aal2): así el test mira solo la puerta de Cloudflare Access.
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: { claims: { aal: 'aal2' } } }) } }),
}));

const TEAM = 'https://equipo.cloudflareaccess.com';
const AUD = 'aud-de-prueba';
let privateKey: CryptoKey;
let jwks: { keys: object[] };

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }] };
});

beforeEach(() => {
  vi.resetModules(); // proxy.ts lee las variables y cachea el JWKS al cargarse
  vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', TEAM);
  vi.stubEnv('CF_ACCESS_AUD', AUD);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.com');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL | string) => {
      expect(String(url)).toBe(`${TEAM}/cdn-cgi/access/certs`);
      return new Response(JSON.stringify(jwks), { headers: { 'content-type': 'application/json' } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const sign = (claims: { iss?: string; aud?: string; exp?: number } = {}) =>
  new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(claims.iss ?? TEAM)
    .setAudience(claims.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '5m')
    .sign(privateKey);

async function run(token?: string, url = 'https://admin.example.com/') {
  const { proxy } = await import('./proxy');
  const headers = token ? { 'cf-access-jwt-assertion': token } : undefined;
  return proxy(new NextRequest(url, { headers }));
}

describe('proxy: Cloudflare Access', () => {
  it('deja pasar un token válido', async () => {
    const response = await run(await sign());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self' 'nonce-");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('404 con otra audiencia', async () => {
    expect((await run(await sign({ aud: 'otra-app' }))).status).toBe(404);
  });

  it('404 con otro emisor', async () => {
    expect((await run(await sign({ iss: 'https://otro.cloudflareaccess.com' }))).status).toBe(404);
  });

  it('404 con el token vencido', async () => {
    expect((await run(await sign({ exp: Math.floor(Date.now() / 1000) - 600 }))).status).toBe(404);
  });

  it('404 sin token', async () => {
    expect((await run()).status).toBe(404);
  });

  it('en producción ignora el bypass de desarrollo', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_DEV_BYPASS_ACCESS', '1');
    expect((await run(undefined, 'http://localhost:3001/')).status).toBe(404);
  });

  it('en desarrollo, con la variable y en localhost, el bypass deja pasar', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADMIN_DEV_BYPASS_ACCESS', '1');
    expect((await run(undefined, 'http://localhost:3001/')).status).toBe(200);
  });
});

describe('proxy: qué rutas lo saltean', () => {
  // Next compila el matcher como una expresión anclada a toda la ruta.
  const throughProxy = async (path: string) => {
    const { config } = await import('./proxy');
    return new RegExp(`^${config.matcher[0]}$`).test(path);
  };

  it.each(['/favicon.ico', '/robots.txt', '/icon.svg', '/apple-icon.png', '/brand/logo.svg', '/_next/static/a.js'])(
    '%s es público: no pasa por el proxy',
    async (path) => expect(await throughProxy(path)).toBe(false),
  );

  it.each(['/', '/gimnasios', '/robots.txt/x', '/robots.txt-otra', '/robotsXtxt', '/favicon.icoX', '/faviconXico'])(
    '%s sí pasa por el proxy (y por la puerta de Access)',
    async (path) => expect(await throughProxy(path)).toBe(true),
  );
});
