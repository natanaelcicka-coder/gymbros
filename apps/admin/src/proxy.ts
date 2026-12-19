// GymBrOS Admin — proxy (Next.js 16).
// Capa 1: Cloudflare Access ya filtró en el borde, pero si alguien entra por la
//         URL directa de Vercel se saltearía Access. Por eso se VERIFICA acá el
//         JWT que agrega Cloudflare (header Cf-Access-Jwt-Assertion).
// Capa 2: sesión de Supabase. Capa 3 (rol de plataforma + MFA aal2): la exigen
//         las funciones admin_* en la base y el layout, que llama a my_workspaces().
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const TEAM_DOMAIN = process.env.CF_ACCESS_TEAM_DOMAIN; // https://<equipo>.cloudflareaccess.com
const AUDIENCE = process.env.CF_ACCESS_AUD; // "Application Audience (AUD) Tag" de la app en Access
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

async function passedCloudflareAccess(request: NextRequest) {
  // Solo en desarrollo local, y solo con la variable explícita
  if (
    process.env.NODE_ENV === 'development' &&
    process.env.ADMIN_DEV_BYPASS_ACCESS === '1' &&
    request.nextUrl.hostname === 'localhost'
  ) {
    return true;
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  // Sin audiencia configurada jose no la exigiría: se corta antes (falla cerrado).
  if (!token || !TEAM_DOMAIN || !AUDIENCE) return false;
  try {
    jwks ??= createRemoteJWKSet(new URL(`${TEAM_DOMAIN}/cdn-cgi/access/certs`));
    await jwtVerify(token, jwks, { issuer: TEAM_DOMAIN, audience: AUDIENCE, algorithms: ['RS256'] });
    return true;
  } catch {
    return false;
  }
}

function buildCsp(nonce: string) {
  // Más estricta que la app: sin terceros, sin analytics.
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'unsafe-inline'`,
    // Vista previa de las fotos de la landing (bucket público).
    `img-src 'self' data: ${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/landing/`,
    `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL}`,
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `base-uri 'none'`,
    `object-src 'none'`,
  ].join('; ');
}

export async function proxy(request: NextRequest) {
  if (!(await passedCloudflareAccess(request))) {
    return new NextResponse('Not found', { status: 404 });
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const forwardHeaders = () => {
    const h = new Headers(request.headers);
    h.set('content-security-policy', csp);
    return h;
  };
  let response = NextResponse.next({ request: { headers: forwardHeaders() } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: { secure: process.env.NODE_ENV === 'production', httpOnly: true },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({
            request: { headers: forwardHeaders() },
          });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  // /monitoring (errores para Sentry) ya pasó por Cloudflare Access: no exige sesión, así llegan también los del login.
  const isAuthPage = path === '/login' || path.startsWith('/auth/') || path === '/mfa' || path === '/monitoring';

  if (!data?.claims && !isAuthPage) {
    const redirect = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  // Con sesión pero sin MFA → a verificar el segundo factor
  if (data?.claims && data.claims.aal !== 'aal2' && !isAuthPage) {
    const redirect = NextResponse.redirect(new URL('/mfa', request.url));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  response.headers.set('content-security-policy', csp);
  response.headers.set('x-robots-tag', 'noindex, nofollow');
  return response;
}

export const config = {
  // brand/ son los logos públicos (los mismos de la app): el login los muestra antes de que haya sesión.
  // Puntos escapados y `$`: sin eso /robots.txt-lo-que-sea o /faviconXico salteaban el proxy (y la puerta de Access).
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$|robots\\.txt$|brand/).*)'],
};
