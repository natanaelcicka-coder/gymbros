import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Check } from 'lucide-react';
import { formatDate, formatDateTime } from '@gymbros/core';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { FrequencyForm, SubscriptionForm } from './report-forms';

export const metadata: Metadata = { title: 'Informe al dueño' };

export default async function OwnerReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const plan = await getGymPlan(gym.gym_id);
  const heading = (
    <div className="grid gap-1">
      <Link className="w-fit text-sm underline underline-offset-4" href={`/panel/${slug}/reportes`}>
        Volver a Reportes
      </Link>
      <h1 className="text-2xl font-semibold">Informe al dueño</h1>
    </div>
  );
  // Sin la función (bajó de Max) se sigue viendo lo que ya salió: solo se bloquea la configuración.
  const enabled = canUse(plan, 'owner_report');

  const supabase = await createClient();
  // Sin figures: esta pantalla solo lista que se envió.
  const [settings, optout, runs] = await Promise.all([
    supabase.from('owner_report_settings').select('frequency').eq('gym_id', gym.gym_id).maybeSingle(),
    supabase.from('owner_report_optouts').select('user_id').eq('gym_id', gym.gym_id).maybeSingle(),
    supabase
      .from('owner_report_runs')
      .select('id, frequency, period_start, period_end, created_at')
      .eq('gym_id', gym.gym_id)
      .order('created_at', { ascending: false })
      .limit(6),
  ]);
  const failed = settings.error || optout.error || runs.error;

  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          Llega a las 9 de la mañana con los mismos números de Reportes. El asunto no lleva montos y el email no incluye
          nombres de socios.
        </p>
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer la configuración del informe. Recargá la página para probar de nuevo.
        </p>
      ) : (
        <>
          {enabled ? (
            <>
              <FrequencyForm gymId={gym.gym_id} frequency={settings.data?.frequency ?? 'weekly'} />
              <SubscriptionForm gymId={gym.gym_id} enabled={!optout.data} />
            </>
          ) : (
            <PlanGate plan={plan} feature="owner_report" slug={slug} isOwner />
          )}

          {(enabled || (runs.data ?? []).length > 0) && (
            <section className="grid gap-2" aria-labelledby="informe-enviados">
              <h2 id="informe-enviados" className="text-base font-semibold">
                Últimos informes
              </h2>
              {(runs.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no salió ningún informe.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {(runs.data ?? []).map((run) => (
                    <li
                      key={run.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                    >
                      <span>
                        {run.frequency === 'monthly' ? 'Mensual' : 'Semanal'}, del {formatDate(run.period_start)} al{' '}
                        {formatDate(run.period_end)}
                        <span className="block text-xs text-muted-foreground">{formatDateTime(run.created_at)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-success">
                        <Check aria-hidden className="size-4" />
                        Enviado
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
