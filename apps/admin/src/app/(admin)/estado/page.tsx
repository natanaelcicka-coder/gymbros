import type { Metadata } from 'next';
import { formatDateTime } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@gymbros/ui';
import { ActionLink, EmptyState, FilterChips, Notice, PageHeader, Panel, StatusPill, TableCard, type Tone } from '@/components/admin-ui';
import { AlertIcon, DangerIcon, OkIcon, ShieldIcon } from '@/components/status-icons';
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
const STATE: Record<CheckState, { tone: Tone; label: string; border: string }> = {
  ok: { tone: 'success', label: 'OK', border: '' },
  warn: { tone: 'warning', label: 'Atención', border: 'border-warning/60' },
  fail: { tone: 'danger', label: 'Falla', border: 'border-destructive/50' },
  unknown: { tone: 'neutral', label: 'Sin datos', border: '' },
};

// Sobre el negro: círculo de color con el ícono adentro (lima con negro; naranja o rojo con blanco, ambos pasan AA).
// En modo oscuro naranja y rojo se aclaran: ahí el ícono va negro.
const OVERALL: Record<Overall, { Icon: typeof OkIcon; label: string; circle: string }> = {
  ok: { Icon: OkIcon, label: 'Todo funcionando', circle: 'bg-brand text-brand-foreground' },
  warn: { Icon: AlertIcon, label: 'Hay algo para mirar', circle: 'bg-warning text-white dark:text-black' },
  fail: { Icon: DangerIcon, label: 'Algo no anda', circle: 'bg-destructive text-destructive-foreground' },
};

const TABLE_LIMIT = 25;

const FILTERS = [
  { id: undefined, label: 'Todos', href: '/estado' },
  { id: 'app', label: 'App', href: '/estado?proyecto=app' },
  { id: 'admin', label: 'Admin', href: '/estado?proyecto=admin' },
] as const;

const pill =
  'inline-flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ proyecto?: string | string[] }> }) {
  const { supabase, platformRole } = await requirePlatformStaff();
  const project = projectFilterSchema.parse((await searchParams).proyecto);

  // admin_job_runs y admin_delivery_stats son solo para superadmin y soporte.
  if (platformRole !== 'superadmin' && platformRole !== 'support') {
    return (
      <div className="grid gap-6">
        <PageHeader eyebrow="Sistema" title="Estado" />
        <EmptyState icon={<ShieldIcon />} title="El estado del sistema lo ven superadmin y soporte.">
          Si necesitás saber si algo anda mal, preguntale a alguien del equipo con uno de esos roles.
        </EmptyState>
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
  const okCount = checks.filter((c) => c.state === 'ok').length;

  const org = sentryOrg();
  const issues = sentry.kind === 'ok' ? sentry.data.issues : [];
  const filtered = project ? issues.filter((i) => projectOf(i.project.slug) === project) : issues;
  const shown = filtered.slice(0, TABLE_LIMIT);
  // atajo: con filtro, "N más" cuenta solo los 100 traídos; alcanza mientras haya menos de 100 sin resolver.
  const more = (project ? filtered.length : sentry.kind === 'ok' ? sentry.data.total : 0) - shown.length;
  const series = sentry.kind === 'ok' ? hourlySeries(sentry.data.hourly) : null;
  const chips = (
    <FilterChips
      label="Filtrar por proyecto"
      items={FILTERS.map((f) => ({ href: f.href, label: f.label, active: project === f.id }))}
    />
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sistema"
        title="Estado"
        description={
          <>
            Actualizado: <time dateTime={now.toISOString()}>{formatDateTime(now)}</time>
          </>
        }
        actions={
          // <a> y no <Link>: una recarga completa vuelve a correr todos los chequeos.
          <a href={project ? `/estado?proyecto=${project}` : '/estado'} className={cn(pill, 'border bg-card hover:bg-muted')}>
            Actualizar
          </a>
        }
      />

      {/* Semáforo general: el bloque negro de la pantalla */}
      <div className="relative isolate grid gap-4 overflow-hidden rounded-3xl bg-[#0b0b0b] p-6 text-white ring-1 ring-white/10">
        <div aria-hidden className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-brand/15 blur-3xl" />
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">Estado general</p>
        <p role="status" className="flex items-center gap-3 text-2xl font-black tracking-tight sm:text-3xl">
          <span className={`grid size-11 shrink-0 place-items-center rounded-full ${overall.circle}`}>
            <overall.Icon className="size-6" />
          </span>
          {overall.label}
        </p>
        <p className="text-sm text-white/60">
          <span className="font-semibold text-brand tabular-nums">
            {okCount} de {checks.length}
          </span>{' '}
          chequeos en OK. Los demás dicen abajo qué pasa.
        </p>
      </div>

      <Panel
        title="Chequeos"
        aria-label="Chequeos"
        actions={
          <ActionLink href="/operacion" variant="outline">
            Ver tareas y avisos en Operación
          </ActionLink>
        }
      >
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {checks.map((check) => {
            const state = STATE[check.state];
            return (
              <li key={check.id} className={cn('grid content-start gap-2 rounded-2xl border bg-background/60 p-4', state.border)}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">{check.name}</span>
                  <StatusPill tone={state.tone}>{state.label}</StatusPill>
                </div>
                <p className="text-sm text-muted-foreground">{check.detail}</p>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="Errores por hora (últimas 24 h)" aria-label="Errores por hora (últimas 24 h)">
        {series ? (
          <figure className="grid gap-2">
            <div
              role="img"
              aria-labelledby="por-hora-resumen"
              className="flex h-36 items-end gap-px rounded-2xl bg-muted px-2 pt-2 sm:gap-1"
            >
              {series.bars.map((bar) => (
                <div
                  key={bar.ts}
                  title={`${bar.hour} h: ${bar.count}`}
                  className={cn('flex-1 rounded-t-sm', bar.count === series.max && bar.count > 0 ? 'bg-highlight' : 'bg-foreground')}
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
            <figcaption id="por-hora-resumen" className="text-sm text-muted-foreground">
              {series.summary}
            </figcaption>
          </figure>
        ) : (
          <Notice tone="info">Sin datos de Sentry. El chequeo de Sentry, arriba, dice por qué.</Notice>
        )}
      </Panel>

      {sentry.kind !== 'ok' ? (
        <Panel title="Errores sin resolver" aria-label="Errores sin resolver">
          <Notice tone="info">Sin datos de Sentry.</Notice>
        </Panel>
      ) : shown.length === 0 ? (
        <Panel title="Errores sin resolver" aria-label="Errores sin resolver" actions={chips}>
          <EmptyState icon={<OkIcon />} title="No hay errores sin resolver." className="border-dashed bg-background/60">
            Sentry no tiene nada pendiente{project ? ' en este proyecto' : ''}.
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-2">
          <TableCard title="Errores sin resolver" actions={chips}>
            <TableHeader>
              <TableRow>
                <TableHead>Error</TableHead>
                <TableHead>Proyecto</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right tabular-nums">Veces</TableHead>
                <TableHead>Última vez</TableHead>
                <TableHead>
                  <span className="sr-only">Enlace</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((issue) => (
                <TableRow key={issue.id}>
                  <TableCell className="min-w-56 whitespace-normal">
                    <span className="font-semibold break-words">{issue.title}</span>
                    {issue.culprit && <span className="block text-xs text-muted-foreground">{issue.culprit}</span>}
                  </TableCell>
                  <TableCell>{projectLabel(issue.project.slug)}</TableCell>
                  <TableCell>
                    <StatusPill tone={issue.substatus === 'regressed' || issue.substatus === 'escalating' ? 'warning' : 'neutral'}>
                      {substatusLabel(issue.substatus)}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{issue.count}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDateTime(issue.lastSeen)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <a
                      className="font-semibold underline underline-offset-4"
                      href={issue.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Ver en Sentry<span className="sr-only"> (se abre en otra pestaña)</span>
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableCard>
          {more > 0 && (
            <p className="px-1 text-sm text-muted-foreground">
              y {more} más en{' '}
              <a
                className="font-semibold text-foreground underline underline-offset-4"
                href={`https://${org}.sentry.io/issues/?query=is%3Aunresolved`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Sentry<span className="sr-only"> (se abre en otra pestaña)</span>
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
