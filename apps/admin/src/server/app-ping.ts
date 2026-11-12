import 'server-only';

/** Ping servidor a servidor a la app de socios. Sin URL configurada → null. */
export async function pingApp(): Promise<{ status: number | null; ms: number } | null> {
  const raw = process.env.NEXT_PUBLIC_APP_URL;
  let url: URL;
  try {
    url = new URL('/', raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const start = performance.now();
  try {
    // manual: un 3xx ya prueba que la app responde; no seguimos redirecciones.
    const res = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(5000) });
    return { status: res.status, ms: Math.round(performance.now() - start) };
  } catch {
    return { status: null, ms: Math.round(performance.now() - start) };
  }
}
