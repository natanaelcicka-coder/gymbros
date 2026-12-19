// Chequeos de /estado: funciones puras (sin fetch) para poder testearlas.
import { summarizeIssues, type SentryResult } from './sentry';

export type CheckState = 'ok' | 'warn' | 'fail' | 'unknown';
export type Check = { id: string; name: string; state: CheckState; detail: string };
export type Overall = 'ok' | 'warn' | 'fail';

/** Una falla pone todo en rojo; atención o "sin datos" en amarillo (no podemos decir que todo anda). */
export function overallStatus(checks: Check[]): Overall {
  if (checks.some((c) => c.state === 'fail')) return 'fail';
  if (checks.some((c) => c.state === 'warn' || c.state === 'unknown')) return 'warn';
  return 'ok';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function databaseCheck(ok: boolean, ms: number): Check {
  const base = { id: 'db', name: 'Base de datos' };
  if (!ok) return { ...base, state: 'fail', detail: 'La base no respondió. Mirá el estado de Supabase.' };
  if (ms > 2000) return { ...base, state: 'warn', detail: `Responde, pero lento (${ms} ms).` };
  return { ...base, state: 'ok', detail: `Responde (${ms} ms).` };
}

export function appCheck(ping: { status: number | null; ms: number } | null): Check {
  const base = { id: 'app', name: 'App pública' };
  if (!ping) {
    return { ...base, state: 'unknown', detail: 'Falta NEXT_PUBLIC_APP_URL en la Admin: no sabemos dónde está la app.' };
  }
  if (ping.status === null) return { ...base, state: 'fail', detail: 'La app no respondió (no contestó o tardó más de 5 segundos).' };
  if (ping.status >= 400) return { ...base, state: 'fail', detail: `La app respondió con error ${ping.status}.` };
  if (ping.ms > 3000) return { ...base, state: 'warn', detail: `Responde, pero lento (${ping.ms} ms).` };
  return { ...base, state: 'ok', detail: `Responde (${ping.ms} ms).` };
}

export type JobRun = { job: string; started_at: string; ok: boolean | null };

const HOUR = 60 * 60 * 1000;
// Lo que programa pg_cron (supabase/migrations/*_cron_storage.sql) y cuánto puede pasar sin correr.
// atajo: lista copiada a mano; si sumás o cambiás un job en pg_cron, actualizalo acá.
export const SCHEDULED_JOBS: { job: string; label: string; maxAgeMs: number }[] = [
  { job: 'end_memberships', label: 'Cerrar membresías', maxAgeMs: 26 * HOUR },
  { job: 'emit_invoices', label: 'Emitir cuotas', maxAgeMs: 26 * HOUR },
  { job: 'apply_late_fees', label: 'Recargos por mora', maxAgeMs: 26 * HOUR },
  { job: 'usage_snapshots', label: 'Foto de uso', maxAgeMs: 26 * HOUR },
  { job: 'cleanup', label: 'Limpieza', maxAgeMs: 26 * HOUR },
  { job: 'due_reminders', label: 'Avisos de vencimiento', maxAgeMs: 26 * HOUR },
  { job: 'weekly_owner_summary', label: 'Resumen semanal', maxAgeMs: 8 * 24 * HOUR },
  { job: 'saas_lifecycle', label: 'Ciclo del plan', maxAgeMs: 26 * HOUR },
  { job: 'owner_reports', label: 'Informe al dueño', maxAgeMs: 26 * HOUR },
  { job: 'cash_alerts', label: 'Alertas de caja', maxAgeMs: 26 * HOUR },
  { job: 'auto_notices', label: 'Avisos automáticos', maxAgeMs: 26 * HOUR },
  { job: 'purge_audit_logs', label: 'Borrar auditoría de más de un año', maxAgeMs: 26 * HOUR },
];

/**
 * Errores en 24 h → atención. Una tarea que no corre → falla: si el job tira una excepción, su fila
 * de job_runs se deshace con la transacción, así que "no corre" también es "se cae siempre".
 */
export function jobsCheck(runs: JobRun[] | null, now: Date): Check {
  const base = { id: 'jobs', name: 'Tareas programadas' };
  if (!runs) return { ...base, state: 'unknown', detail: 'No pudimos leer las tareas.' };
  if (runs.length === 0) return { ...base, state: 'unknown', detail: 'Todavía no corrió ninguna tarea.' };

  const last = new Map<string, number>();
  for (const run of runs) {
    const t = new Date(run.started_at).getTime();
    if (t > (last.get(run.job) ?? 0)) last.set(run.job, t);
  }
  const labelOf = (job: string) => SCHEDULED_JOBS.find((j) => j.job === job)?.label ?? job;
  // Sin corridas propias cuenta desde la más vieja que vemos: en un entorno nuevo la semanal
  // todavía no tuvo su lunes y eso no es una falla.
  const oldest = Math.min(...runs.map((r) => new Date(r.started_at).getTime()));
  const stale = SCHEDULED_JOBS.filter((j) => now.getTime() - (last.get(j.job) ?? oldest) > j.maxAgeMs).map((j) => j.label);
  const failed = [
    ...new Set(
      runs.filter((r) => r.ok === false && now.getTime() - new Date(r.started_at).getTime() <= 24 * HOUR).map((r) => r.job),
    ),
  ].map(labelOf);

  if (stale.length > 0) {
    const extra = failed.length > 0 ? ` Con errores en 24 h: ${failed.join(', ')}.` : '';
    return { ...base, state: 'fail', detail: `No corren a horario: ${stale.join(', ')}.${extra}` };
  }
  if (failed.length > 0) return { ...base, state: 'warn', detail: `Con errores en las últimas 24 h: ${failed.join(', ')}.` };
  return { ...base, state: 'ok', detail: `Las ${SCHEDULED_JOBS.length} tareas corrieron a horario y sin errores.` };
}

// failed_24h y overdue llegan desde la migración 20261119000001; una base sin ella no los manda.
export type DeliveryStats = { pending: number; sending: number; failed: number; failed_24h?: number; overdue?: number };

/** Atrasados más de 15 min (el worker corre cada minuto) → falla; fallidos en 24 h → atención. */
export function deliveriesCheck(stats: DeliveryStats | null): Check {
  const base = { id: 'deliveries', name: 'Cola de avisos' };
  if (!stats) return { ...base, state: 'unknown', detail: 'No pudimos leer la cola de avisos.' };
  const queue = `Pendientes: ${stats.pending} · enviándose: ${stats.sending} · fallidos en total: ${stats.failed}.`;
  const overdue = stats.overdue ?? 0;
  const failed24h = stats.failed_24h ?? 0;
  if (overdue > 0) {
    return {
      ...base,
      state: 'fail',
      detail: `La cola está trabada: ${plural(overdue, 'aviso atrasado', 'avisos atrasados')} más de 15 minutos. Revisá app_url y cron_secret en el Vault de Supabase, y en Vercel las variables de envío (RESEND_API_KEY, EMAIL_FROM y las VAPID). Si lo atrasado son emails, mirá Sentry: Resend puede estar rechazando por la clave o por el cupo del día o del mes; salen solos al arreglarlo. ${queue}`,
    };
  }
  if (failed24h > 0) {
    return { ...base, state: 'warn', detail: `${plural(failed24h, 'aviso falló', 'avisos fallaron')} en las últimas 24 h. ${queue}` };
  }
  return { ...base, state: 'ok', detail: `Sale todo a tiempo. ${queue}` };
}

export function sentryCheck(result: SentryResult, now: Date): Check {
  const base = { id: 'sentry', name: 'Errores (Sentry)' };
  if (result.kind === 'missing-token') {
    return {
      ...base,
      state: 'unknown',
      detail:
        'Falta conectar Sentry: creá un token de solo lectura en Sentry (org:read, project:read, event:read) y cargalo en Vercel como SENTRY_API_TOKEN.',
    };
  }
  if (result.kind === 'bad-token') {
    return {
      ...base,
      state: 'unknown',
      detail: 'El token de Sentry no es válido o no tiene permisos de lectura: revisá SENTRY_API_TOKEN en Vercel.',
    };
  }
  if (result.kind === 'error') return { ...base, state: 'unknown', detail: 'No pudimos leer Sentry. Probá de nuevo en un rato.' };

  const s = summarizeIssues(result.data.issues, result.data.total, now);
  if (s.unresolved === 0) return { ...base, state: 'ok', detail: 'No hay errores sin resolver.' };
  const atLeast = s.partial ? 'al menos ' : '';
  const parts = [
    `${s.unresolved} sin resolver`,
    `${atLeast}${plural(s.new24h, 'nuevo', 'nuevos')} en 24 h`,
    `${atLeast}${plural(s.regressed, 'volvió a aparecer', 'volvieron a aparecer')}`,
  ];
  if (s.escalating > 0) parts.push(`${atLeast}${s.escalating} escalando`);
  const state = s.new24h + s.regressed + s.escalating > 0 ? 'warn' : 'ok';
  return { ...base, state, detail: `${parts.join(' · ')}.` };
}

const hourFormat = new Intl.DateTimeFormat('es-AR', {
  hour: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

export type HourlySeries = { bars: { ts: number; hour: string; count: number }[]; total: number; max: number; summary: string };

/** Barras por hora en la zona de Argentina, con un resumen en texto para lectores de pantalla. */
export function hourlySeries(hourly: [number, number][]): HourlySeries {
  const bars = hourly.map(([ts, count]) => ({ ts, hour: hourFormat.format(new Date(ts * 1000)), count }));
  const total = bars.reduce((sum, b) => sum + b.count, 0);
  const peak = bars.reduce<(typeof bars)[number] | null>((best, b) => (b.count > (best?.count ?? 0) ? b : best), null);
  const summary =
    total === 0 || !peak
      ? 'Sin errores en las últimas 24 h.'
      : `${plural(total, 'error', 'errores')} en las últimas 24 h, el pico fue a las ${peak.hour} h (${peak.count}).`;
  return { bars, total, max: peak?.count ?? 0, summary };
}
