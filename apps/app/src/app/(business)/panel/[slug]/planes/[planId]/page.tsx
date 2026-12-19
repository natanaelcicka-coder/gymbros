import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { z } from 'zod';
import { formatDate, formatMoney, gymToday } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { EditPlanForm, PlanPriceForm } from './edit-forms';

export const metadata: Metadata = { title: 'Editar plan' };

export default async function EditPlanPage({ params }: { params: Promise<{ slug: string; planId: string }> }) {
  const { slug, planId } = await params;
  if (!z.uuid().safeParse(planId).success) notFound();
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [{ data: plan }, { data: prices }, { count }] = await Promise.all([
    supabase
      .from('gym_plans')
      .select('id, name, description, period_unit, period_count, active')
      .eq('gym_id', gym.gym_id)
      .eq('id', planId)
      .maybeSingle(),
    supabase.from('gym_plan_prices').select('id, amount, valid_from').eq('plan_id', planId).order('valid_from'),
    // Solo para explicar de entrada que la duración no cambia; la base lo vuelve a controlar.
    supabase
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('gym_id', gym.gym_id)
      .eq('plan_id', planId),
  ]);
  if (!plan) notFound();

  const today = gymToday();
  const current = [...(prices ?? [])].reverse().find((p) => p.valid_from <= today);
  const changedToday = (prices ?? []).some((p) => p.valid_from === today);
  // El precio de hoy borra el aumento programado (set_plan_price): se avisa antes de guardar.
  const scheduled = (prices ?? []).filter((p) => p.valid_from > today);
  // Un aumento con cuotas ya emitidas no se borra: desde su fecha vuelve a regir sobre el precio de hoy.
  const { data: used } = scheduled.length
    ? await supabase
        .from('invoices')
        .select('plan_price_id')
        .eq('gym_id', gym.gym_id)
        .in('plan_price_id', scheduled.map((p) => p.id))
    : { data: [] };
  const usedIds = new Set((used ?? []).map((i) => i.plan_price_id));
  const kept = scheduled.filter((p) => usedIds.has(p.id));
  const dropped = scheduled.filter((p) => !usedIds.has(p.id));
  const inUse = (count ?? 0) > 0;
  const back = `/panel/${slug}/planes`;

  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-3">
        <Link
          href={back}
          className="inline-flex w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Planes
        </Link>
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">Editar plan</h1>
          <p className="text-sm text-muted-foreground">{plan.name}</p>
        </div>
      </div>

      <section aria-labelledby="datos" className="grid gap-4 rounded-2xl border bg-card p-5">
        <h2 id="datos" className="font-bold">
          Datos del plan
        </h2>
        <EditPlanForm
          gymId={gym.gym_id}
          slug={slug}
          plan={{
            id: plan.id,
            name: plan.name,
            description: plan.description ?? '',
            periodUnit: plan.period_unit,
            periodCount: plan.period_count,
          }}
          inUse={inUse}
        />
      </section>

      <section aria-labelledby="precio" className="grid gap-4 rounded-2xl border bg-card p-5">
        <div className="grid gap-1">
          <h2 id="precio" className="font-bold">
            Precio
          </h2>
          <p className="text-sm text-muted-foreground">
            Precio actual:{' '}
            <span className="font-semibold text-foreground">{current ? formatMoney(current.amount) : '—'}</span>. El
            nuevo rige desde hoy para las cuotas que se emitan de acá en adelante; las que ya salieron no cambian. Para
            un aumento con fecha más adelante usá “Aumento programado” en Planes.
          </p>
        </div>
        {scheduled.length > 0 && (
          <p id="price-scheduled" className="flex gap-2 rounded-xl border bg-accent/50 p-3 text-sm">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              Este plan tiene un aumento programado:{' '}
              {scheduled.map((p) => `${formatMoney(p.amount)} desde el ${formatDate(p.valid_from)}`).join(' y ')}.
              {dropped.length > 0 &&
                ` Si cambiás el precio hoy, ${kept.length > 0 ? `el del ${dropped.map((p) => formatDate(p.valid_from)).join(' y ')}` : 'ese aumento'} se borra y queda solo el precio nuevo. Si lo querés mantener, volvé a programarlo después desde Planes.`}
              {kept
                .map(
                  (p) =>
                    ` El del ${formatDate(p.valid_from)} ya tiene cuotas emitidas y no se borra: si cambiás el precio hoy, el nuevo rige solo hasta esa fecha y desde ahí vuelve ${formatMoney(p.amount)}.`,
                )
                .join('')}
            </span>
          </p>
        )}
        <PlanPriceForm
          gymId={gym.gym_id}
          slug={slug}
          planId={plan.id}
          changedToday={changedToday}
          hasScheduled={scheduled.length > 0}
        />
      </section>

      <section aria-labelledby="borrar" className="grid gap-2 rounded-2xl border bg-card p-5">
        <h2 id="borrar" className="font-bold">
          Borrar o desactivar
        </h2>
        <p className="text-sm text-muted-foreground">
          {inUse
            ? 'Este plan tiene o tuvo socios: no se borra, porque sus cuotas y pagos quedan en el historial. Desactivalo desde Planes para que no aparezca en las altas nuevas; si tiene socios activos, ahí mismo los podés pasar a otro plan.'
            : 'Este plan nunca lo usó nadie: lo podés borrar desde Planes.'}
        </p>
        <Link
          href={back}
          className="w-fit text-sm font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ir a Planes
        </Link>
      </section>
    </div>
  );
}
