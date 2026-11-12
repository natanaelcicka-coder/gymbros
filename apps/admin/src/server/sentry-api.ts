import 'server-only';
import { eventsStatsSchema, hourlyCounts, issuesSchema, type SentryResult } from '@/lib/sentry';

// Token de SOLO LECTURA (org:read, project:read, event:read). No es el SENTRY_AUTH_TOKEN de los
// source maps: ese tiene scope org:ci y no puede leer issues. Nunca va al navegador ni a los logs.
const API = 'https://sentry.io/api/0';
// Hasta 100 (el tope de Sentry): alcanza para contar nuevos y regresiones; la tabla muestra 25.
const ISSUES_LIMIT = 100;

export function sentryOrg(): string {
  const org = process.env.SENTRY_ORG || 'gymbros-mw';
  // Va en la URL: solo un slug válido.
  return /^[a-z0-9-]+$/.test(org) ? org : 'gymbros-mw';
}

export async function fetchSentryOverview(): Promise<SentryResult> {
  const token = process.env.SENTRY_API_TOKEN;
  if (!token) return { kind: 'missing-token' };

  const org = sentryOrg();
  // no-store: es una pantalla de estado y "Actualizar" tiene que traer lo de ahora.
  const init: RequestInit = {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  };
  try {
    const [issuesRes, statsRes] = await Promise.all([
      fetch(`${API}/organizations/${org}/issues/?project=-1&query=is:unresolved&statsPeriod=14d&sort=freq&limit=${ISSUES_LIMIT}`, init),
      fetch(
        `${API}/organizations/${org}/events-stats/?project=-1&statsPeriod=24h&interval=1h&yAxis=count()&dataset=errors`,
        init,
      ),
    ]);
    // 401/403: el token está mal o le faltan permisos; esperar no lo arregla.
    if ([issuesRes.status, statsRes.status].some((s) => s === 401 || s === 403)) return { kind: 'bad-token' };
    if (!issuesRes.ok || !statsRes.ok) return { kind: 'error' };

    const issues = issuesSchema.safeParse(await issuesRes.json());
    const stats = eventsStatsSchema.safeParse(await statsRes.json());
    if (!issues.success || !stats.success) return { kind: 'error' };

    const hits = Number(issuesRes.headers.get('x-hits'));
    const total = Number.isSafeInteger(hits) && hits >= issues.data.length ? hits : issues.data.length;
    return { kind: 'ok', data: { issues: issues.data, total, hourly: hourlyCounts(stats.data) } };
  } catch {
    // Timeout o red: sin loguear nada (la respuesta podría traer títulos de errores).
    return { kind: 'error' };
  }
}
