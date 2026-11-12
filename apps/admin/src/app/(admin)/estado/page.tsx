import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDateTime } from '@gymbros/core';
import { projectFilterSchema, projectLabel, projectOf, substatusLabel } from '@/lib/sentry';
import {
  appCheck,
  databaseCheck,
  deliveriesCheck,
  hourlySeries,
  jobsCheck,
  overallStatus,
  sentryCheck,
  type CheckState,
  type Overall,
} from '@/lib/system-status';
import { pingApp } from '@/server/app-ping';
import { requirePlatformStaff } from '@/server/guard';
import { readOperations } from '@/server/operations-status';
import { fetchSentryOverview, sentryOrg } from '@/server/sentry-api';

export const metadata: Metadata = { title: 'Estado' };

// Nunca solo color: cada estado lleva ícono y texto (AGENTS.md §3).
const STATE: Record<CheckState, { icon: string; label: string; className: string }> = {
  ok: { icon: '✓', label: 'OK', className: 'text-success' },
  warn: { icon: '!', label: 'Atención', className: 'text-warning' },
  fail: { icon: '✕', label: 'Falla', className: 'text-destructive' },
  unknown: { icon: '?', label: 'Sin datos', className: 'text-muted-foreground' },
};

const OVERALL: Record<Overall, { icon: string; label: string; className: string }> = {
  ok: { icon: '✓', label: 'Todo funcionando', className: 'border-success text-success' },
  warn: { icon: '!', label: 'Hay algo para mirar', className: 'border-warning text-warning' },
  fail: { icon: '✕', label: 'Algo no anda', className: 'border-destructive text-destructive' },
};

const TABLE_LIMIT = 25;

const FILTERS = [
  { id: undefined, label: 'Todos', href: '/estado' },
  { id: 'app', label: 'App', href: '/estado?proyecto=app' },
  { id: 'admin', label: 'Admin', href: '/estado?proyecto=admin' },
] as const;

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ proyecto?: string | string[] }> }) {
  const { supabase, platformRole } = await requirePlatformStaff();
  const project = projectFilterSchema.parse((await searchParams).proyecto);

  // admin_job_runs y admin_delivery_stats son solo para superadmin y soporte.
  if (platformRole !== 'superadmin' && platformRole !== 'support') {
    return (
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold">Estado</h1>
        <p className="text-sm text-muted-foreground">El estado del sistema lo ven superadmin y soporte.</p>
      </div>
    );
  }

  // En paralelo y sin tirar: cada fuente devuelve su error, así la página se muestra igual.
  const [ops, ping, sentry] = await Promise.all([readOperations(supabase), pingApp(), fetchSentryOverview()]);

  const now = new Date();
  const checks = [
    databaseCheck(ops.ok, ops.ms),
    appCheck(ping),
    jobsCheck(ops.runs, now),
    deliveriesCheck(ops.stats),
    sentryCheck(sentry, now),
  ];
  const overall = OVERALL[overallStatus(checks)];

  const org = sentryOrg();
  const issues = sentry.kind === 'ok' ? sentry.data.issues : [];
  const filtered = project ? issues.filter((i) => projectOf(i.project.slug) === project) : issues;
  const shown = filtered.slice(0, TABLE_LIMIT);
  // atajo: con filtro, "N más" cuenta solo los 100 traídos; alcanza mientras haya menos de 100 sin resolver.
  const more = (project ? filtered.length : sentry.kind === 'ok' ? sentry.data.total : 0) - shown.length;
  const series = sentry.kind === 'ok' ? hourlySeries(sentry.data.hourly) : null;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">Estado</h1>
          <p className="text-sm text-muted-foreground">
            Actualizado: <time dateTime={now.toISOString()}>{formatDateTime(now)}</time>
          </p>
        </div>
        {/* <a> y no <Link>: una recarga completa vuelve a correr todos los chequeos. */}
        <a
          href={project ? `/estado?proyecto=${project}` : '/estado'}
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
        >
          Actualizar
        </a>
      </div>

      <p role="status" className={`flex items-center gap-2 rounded-lg border-2 p-3 text-lg font-semibold ${overall.className}`}>
        <span aria-hidden="true">{overall.icon}</span>
        {overall.label}
      </p>

      <section aria-labelledby="chequeos" className="grid gap-2">
        <h2 id="chequeos" className="text-lg font-medium">
          Chequeos
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {checks.map((check) => {
            const state = STATE[check.state];
            return (
              <li key={check.id} className="grid gap-1 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{check.name}</span>
                  <span className={`flex items-center gap-1 text-sm font-medium ${state.className}`}>
                    <span aria-hidden="true">{state.icon}</span>
                    {state.label}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">{check.detail}</p>
              </li>
            );
          })}
        </ul>
        <p className="text-sm">
          <Link className="underline" href="/operacion">
            Ver tareas y avisos en Operación
          </Link>
        </p>
      </section>

      <section aria-labelledby="por-hora" className="grid gap-2">
        <h2 id="por-hora" className="text-lg font-medium">
          Errores por hora (últimas 24 h)
        </h2>
        {series ? (
          <figure className="grid gap-1">
            <div role="img" aria-labelledby="por-hora-resumen" className="flex h-32 items-end gap-px border-b sm:gap-1">
              {series.bars.map((bar) => (
                <div
                  key={bar.ts}
                  title={`${bar.hour} h: ${bar.count}`}
                  className="flex-1 rounded-t-sm bg-primary"
                  style={{ height: series.max ? `${(bar.count / series.max) * 100}%` : 0, minHeight: bar.count ? 2 : 0 }}
                />
              ))}
            </div>
            {series.bars.length > 0 && (
              <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground">
                <span>{series.bars[0]?.hour} h</span>
                <span>{series.bars.at(-1)?.hour} h</span>
              </div>
            )}
            <figcaption id="por-hora-resumen" className="text-sm text-muted-foreground">{series.summary}</figcaption>
          </figure>
        ) : (
          <p className="text-sm text-muted-foreground">Sin datos de Sentry.</p>
        )}
      </section>

      <section aria-labelledby="sin-resolver" className="grid gap-2">
        <h2 id="sin-resolver" className="text-lg font-medium">
          Errores sin resolver
        </h2>
        {sentry.kind !== 'ok' ? (
          <p className="text-sm text-muted-foreground">Sin datos de Sentry.</p>
        ) : (
          <>
            <nav aria-label="Filtrar por proyecto" className="flex flex-wrap gap-2 text-sm">
              {FILTERS.map((filter) => (
                <Link
                  key={filter.label}
                  href={filter.href}
                  aria-current={project === filter.id ? 'page' : undefined}
                  className={`rounded-md border px-2.5 py-1 ${project === filter.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
                >
                  {filter.label}
                </Link>
              ))}
            </nav>
            {shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay errores sin resolver.</p>
            ) : (
              <div
                // relative: sin esto los textos sr-only de la tabla escapan del scroll y desbordan la página en 375 px.
                className="relative overflow-x-auto"
              >
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="p-2">Error</th>
                      <th className="p-2">Proyecto</th>
                      <th className="p-2">Estado</th>
                      <th className="p-2">Veces</th>
                      <th className="p-2">Personas</th>
                      <th className="p-2">Última vez</th>
                      <th className="p-2">
                        <span className="sr-only">Enlace</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((issue) => (
                      <tr key={issue.id} className="border-b align-top">
                        <td className="min-w-56 p-2">
                          <span className="font-medium break-words">{issue.title}</span>
                          {issue.culprit && <span className="block text-xs text-muted-foreground">{issue.culprit}</span>}
                        </td>
                        <td className="p-2">{projectLabel(issue.project.slug)}</td>
                        <td className="p-2 whitespace-nowrap">{substatusLabel(issue.substatus)}</td>
                        <td className="p-2">{issue.count}</td>
                        <td className="p-2">{issue.userCount}</td>
                        <td className="p-2 whitespace-nowrap">{formatDateTime(issue.lastSeen)}</td>
                        <td className="p-2 whitespace-nowrap">
                          <a className="underline" href={issue.permalink} target="_blank" rel="noopener noreferrer">
                            Ver en Sentry<span className="sr-only"> (se abre en otra pestaña)</span>
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {more > 0 && (
              <p className="text-sm">
                y {more} más en{' '}
                <a
                  className="underline"
                  href={`https://${org}.sentry.io/issues/?query=is%3Aunresolved`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Sentry<span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
