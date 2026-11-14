import { NextResponse, type NextRequest } from 'next/server';

/** Respuesta JSON que nadie guarda en caché: lleva un desafío de un solo uso o el resultado del ingreso. */
export const json = (status: number, body: object) =>
  NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** Contra el login CSRF: el POST tiene que salir de una página de la propia Admin (el navegador siempre manda Origin). */
export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  return !!origin && URL.canParse(origin) && new URL(origin).host === request.nextUrl.host;
}
