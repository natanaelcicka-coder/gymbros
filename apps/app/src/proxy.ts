// Next.js 16: este archivo se llama proxy.ts (antes middleware.ts) y corre en Node.js.
// Hace tres cosas en cada request:
//   1. refresca la sesión de Supabase (cookies)
//   2. genera el nonce y el Content-Security-Policy
//   3. manda al login a quien no tiene sesión en rutas privadas
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

// /api/internal/ no lleva cookies (lo llama pg_cron): cada ruta de ahí valida su propio CRON_SECRET.
// /empezar: alta del dueño (nombre del gimnasio antes de la cuenta). /j/ e /i/: bienvenida del QR y de la invitación para quien no tiene cuenta.
const PUBLIC_PREFIXES = [
  '/login',
  '/signup',
  '/empezar',
  '/j/',
  '/i/',
  '/forgot-password',
  '/auth/',
  '/legal/',
  '/monitoring',
  '/api/internal/',
];

export function isPublic(path: string) {
  return path === '/' || PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p.endsWith('/') ? p : p + '/'));
}

/**
 * Con NEXT_PUBLIC_SITE_URL (solo en producción) www muestra la portada y lo legal; todo lo demás vive en la app,
 * así la sesión queda siempre en un solo dominio. Sin esa variable (local, previews) no cambia nada.
 */
export function siteRedirect(
  url: URL,
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL,
  appUrl = process.env.NEXT_PUBLIC_APP_URL,
): URL | null {
  if (!siteUrl || !appUrl) return null;
  const site = new URL(siteUrl);
  const app = new URL(appUrl);
  if (site.host === app.host) return null;
  const path = url.pathname;
  if (url.host === site.host) {
    // /monitoring: túnel de Sentry de la portada (un POST no puede seguir un redirect a otro dominio).
    if (path === '/' || path.startsWith('/legal/') || path === '/monitoring') return null;
    // Concatenar el origen: con new URL(path, app) un path //otro-sitio.com se toma como dominio (redirect abierto).
    return new URL(app.origin + path + url.search);
  }
  // En la app, la raíz es el login (que manda a su inicio a quien ya entró).
  if (url.host === app.host && path === '/') return new URL('/login', app);
  return null;
}

function buildCsp(nonce: string) {
  const isDev = process.env.NODE_ENV !== 'production';
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    // Fotos de perfil (URL firmada) y logos de gimnasios: solo la ruta de Storage de nuestro Supabase.
    `img-src 'self' blob: data: ${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/`,
    `font-src 'self'`,
    `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL}`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export async function proxy(request: NextRequest) {
  const moved = siteRedirect(request.nextUrl);
  if (moved) return NextResponse.redirect(moved, 308);

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);

  // Next lee el nonce del header CSP del request y lo aplica a sus scripts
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
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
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

  // No poner lógica entre createServerClient y getClaims (puede cerrar sesiones al azar).
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const path = request.nextUrl.pathname;

  if (!claims && !isPublic(path)) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('next', path + request.nextUrl.search);
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    redirect.headers.set('content-security-policy', csp);
    return redirect;
  }

  response.headers.set('content-security-policy', csp);
  return response;
}

export const config = {
  matcher: [
    // Todo menos estáticos, imágenes, íconos, manifest y service worker
    '/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
