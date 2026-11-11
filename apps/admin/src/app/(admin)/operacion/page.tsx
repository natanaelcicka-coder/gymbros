import type { Metadata } from 'next';
import { formatDateTime } from '@gymbros/core';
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

export default async function OperationsPage() {
  const { supabase } = await requirePlatformStaff();
  const [runsResult, statsResult] = await Promise.all([
    supabase.rpc('admin_job_runs', { p_limit: 50 }),
    supabase.rpc('admin_delivery_stats'),
  ]);

  const runs = (runsResult.data as unknown as JobRun[] | null) ?? [];
  const stats = statsResult.data as unknown as DeliveryStats | null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Operación</h1>
        <p className="text-sm text-muted-foreground">Tareas programadas y cola de avisos.</p>
      </div>

      {(runsResult.error || statsResult.error) && (
        <p role="alert" className="text-sm text-destructive">
          No pudimos leer todo el estado de la operación. Probá de nuevo.
        </p>
      )}

      {stats && (
        <section className="grid gap-1 text-sm">
          <h2 className="text-lg font-medium">Avisos</h2>
          <p>
            Pendientes: {stats.pending} · Enviándose: {stats.sending} · Enviados: {stats.sent} · Omitidos:{' '}
            {stats.skipped} · Fallidos: {stats.failed}
          </p>
          {stats.last_attempt_at && (
            <p className="text-muted-foreground">Último intento: {formatDateTime(stats.last_attempt_at)}</p>
          )}
        </section>
      )}

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Últimas tareas</h2>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no corrió ninguna tarea.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="p-2">Tarea</th>
                  <th className="p-2">Empezó</th>
                  <th className="p-2">Resultado</th>
                  <th className="p-2">Procesados</th>
                  <th className="p-2">Errores</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id} className="border-b">
                    <td className="p-2">{run.job}</td>
                    <td className="p-2">{formatDateTime(run.started_at)}</td>
                    <td className="p-2">{run.ok === null ? 'corriendo' : run.ok ? 'ok' : (run.detail ?? 'error')}</td>
                    <td className="p-2">{run.processed}</td>
                    <td className="p-2">{run.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
