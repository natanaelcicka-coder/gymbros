import type { Metadata } from 'next';
import { formatDateTime } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@gymbros/ui';
import { ActionLink, EmptyState, Notice, PageHeader, StatTile, StatusPill, TableCard } from '@/components/admin-ui';
import { ClockIcon, ShieldIcon } from '@/components/status-icons';
import { SCHEDULED_JOBS } from '@/lib/system-status';
import { requirePlatformStaff } from '@/server/guard';

export const metadata: Metadata = { title: 'Operación' };

type JobRun = {
  id: number;
  job: string;
  started_at: string;
  finished_at: string | null;
  ok: boolean | null;
  processed: number;
  errors: number;
  detail: string | null;
};

type DeliveryStats = {
  pending: number;
  sending: number;
  sent: number;
  skipped: number;
  failed: number;
  last_attempt_at: string | null;
};

const JOB_LABEL = new Map(SCHEDULED_JOBS.map((j) => [j.job, j.label]));

export default async function OperationsPage() {
  const { supabase, platformRole } = await requirePlatformStaff();

  // admin_job_runs y admin_delivery_stats son solo para superadmin y soporte (mismo corte que /estado).
  if (platformRole !== 'superadmin' && platformRole !== 'support') {
    return (
      <div className="grid gap-6">
        <PageHeader eyebrow="Sistema" title="Operación" />
        <EmptyState icon={<ShieldIcon />} title="La operación la ven superadmin y soporte.">
          Si necesitás saber si algo anda mal, preguntale a alguien del equipo con uno de esos roles.
        </EmptyState>
      </div>
    );
  }

  const [runsResult, statsResult] = await Promise.all([
    supabase.rpc('admin_job_runs', { p_limit: 50 }),
    supabase.rpc('admin_delivery_stats'),
  ]);

  const runs = (runsResult.data as unknown as JobRun[] | null) ?? [];
  const stats = statsResult.data as unknown as DeliveryStats | null;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sistema"
        title="Operación"
        description="Tareas programadas y cola de avisos."
        actions={
          <ActionLink href="/estado" variant="outline">
            Ver estado del sistema
          </ActionLink>
        }
      />

      {(runsResult.error || statsResult.error) && (
        <Notice tone="danger">No pudimos leer todo el estado de la operación. Probá de nuevo.</Notice>
      )}

      {stats && (
        <section aria-labelledby="avisos" className="grid gap-3">
          <h2 id="avisos" className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Avisos
          </h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <StatTile
              tone="hero"
              label="Enviados"
              value={stats.sent}
              hint={stats.last_attempt_at ? `Último intento: ${formatDateTime(stats.last_attempt_at)}` : 'Sin intentos registrados.'}
              className="col-span-2"
            />
            <StatTile label="Pendientes" value={stats.pending} />
            <StatTile label="Enviándose" value={stats.sending} />
            <StatTile label="Omitidos" value={stats.skipped} />
            <StatTile
              label="Fallidos"
              value={stats.failed}
              tone={stats.failed > 0 ? 'danger' : 'success'}
              hint={stats.failed > 0 ? 'Avisos que no salieron.' : 'Ninguno.'}
            />
          </div>
        </section>
      )}

      {runs.length === 0 ? (
        <section aria-labelledby="ultimas-tareas" className="grid gap-3">
          <h2 id="ultimas-tareas" className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Últimas tareas
          </h2>
          <EmptyState icon={<ClockIcon />} title="Todavía no corrió ninguna tarea.">
            Las tareas programadas corren solas en la base (pg_cron). Apenas corra la primera, aparece acá con su resultado.
          </EmptyState>
        </section>
      ) : (
        <TableCard title="Últimas tareas" description={`Las últimas ${runs.length} corridas, de la más nueva a la más vieja.`}>
          <TableHeader>
            <TableRow>
              <TableHead>Tarea</TableHead>
              <TableHead>Empezó</TableHead>
              <TableHead>Resultado</TableHead>
              <TableHead className="text-right tabular-nums">Procesados</TableHead>
              <TableHead className="text-right tabular-nums">Errores</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((run) => (
              <TableRow key={run.id}>
                <TableCell>
                  <span className="block font-semibold">{JOB_LABEL.get(run.job) ?? run.job}</span>
                  {JOB_LABEL.has(run.job) && <span className="block font-mono text-xs text-muted-foreground">{run.job}</span>}
                </TableCell>
                <TableCell>{formatDateTime(run.started_at)}</TableCell>
                <TableCell className="whitespace-normal">
                  {run.ok === null ? (
                    <StatusPill tone="neutral">Corriendo</StatusPill>
                  ) : run.ok ? (
                    <StatusPill tone="success">OK</StatusPill>
                  ) : (
                    <div className="grid min-w-48 gap-1">
                      <StatusPill tone="danger">Error</StatusPill>
                      {run.detail && <span className="text-xs text-muted-foreground break-words">{run.detail}</span>}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{run.processed}</TableCell>
                <TableCell className={cn('text-right tabular-nums', run.errors > 0 && 'font-bold text-destructive')}>
                  {run.errors}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </TableCard>
      )}
    </div>
  );
}
