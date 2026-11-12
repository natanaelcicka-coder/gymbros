import 'server-only';
import type { DeliveryStats, JobRun } from '@/lib/system-status';
import type { createClient } from '@/lib/supabase/server';

/** Tareas y cola de avisos para /estado, midiendo cuánto tarda la base en contestar. null = no se pudo leer. */
export async function readOperations(supabase: Awaited<ReturnType<typeof createClient>>) {
  const start = performance.now();
  // 200 corridas (el tope de la RPC) ≈ 4 semanas de tareas: alcanza para ver la semanal.
  const [runs, stats] = await Promise.all([
    supabase.rpc('admin_job_runs', { p_limit: 200 }),
    supabase.rpc('admin_delivery_stats'),
  ]);
  return {
    ms: Math.round(performance.now() - start),
    ok: !runs.error && !stats.error,
    runs: runs.error ? null : ((runs.data as unknown as JobRun[] | null) ?? []),
    stats: stats.error ? null : (stats.data as unknown as DeliveryStats | null),
  };
}
