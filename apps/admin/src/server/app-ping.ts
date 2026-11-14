import 'server-only';

type Ping = { status: number | null; ms: number };
// Mismo umbral que appCheck: por encima de esto Estado avisa "lento".
const SLOW_MS = 3000;

async function once(url: URL): Promise<Ping> {
  const start = performance.now();
  try {
    // manual: un 3xx ya prueba que la app responde; no seguimos redirecciones.
    const res = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(5000) });
    return { status: res.status, ms: Math.round(performance.now() - start) };
  } catch {
    return { status: null, ms: Math.round(performance.now() - start) };
  }
}

/** Ping servidor a servidor a la app de socios. Sin URL configurada → null. */
export async function pingApp(): Promise<Ping | null> {
  const raw = process.env.NEXT_PUBLIC_APP_URL;
  let url: URL;
  try {
    url = new URL('/', raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const first = await once(url);
  // Con poco tráfico la app duerme y el primer pedido tarda segundos una sola vez (arranque en frío):
  // se mide de nuevo y vale la segunda. Si de verdad está lenta o caída, la segunda también lo dice.
  return first.status === null || first.ms > SLOW_MS ? once(url) : first;
}
