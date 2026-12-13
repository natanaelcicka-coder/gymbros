import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatMoney, gymToday } from '@gymbros/core';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { CreatePlanForm, IncreaseForm } from './plan-forms';
import { PlanRowActions } from './plan-row-actions';

export const metadata: Metadata = { title: 'Planes' };

type Price = { amount: number; valid_from: string };

export default async function PlansPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [plans, prices, gymPlan] = await Promise.all([
    supabase
      .from('gym_plans')
      .select('id, name, description, period_unit, period_count, active')
      .eq('gym_id', gym.gym_id)
      .order('name'),
    supabase.from('gym_plan_prices').select('plan_id, amount, valid_from').eq('gym_id', gym.gym_id).order('valid_from'),
    getGymPlan(gym.gym_id),
  ]);
  // Solo para mostrar "Borrar" y cuántos socios se pasarían de plan; la base lo vuelve a controlar.
  // Se cuenta en la base: traer las filas corta en 1000 y el número quedaba mal en los gimnasios grandes.
  const counted = await Promise.all(
    (plans.data ?? []).map(async (plan) => {
      const count = () =>
        supabase
          .from('memberships')
          .select('id', { count: 'exact', head: true })
          .eq('gym_id', gym.gym_id)
          .eq('plan_id', plan.id);
      const [used, active] = await Promise.all([
        count(),
        // Las que ya tienen baja programada (incluidas las que se pasaron de plan) no se vuelven a mover.
        count().eq('status', 'active').is('cancel_effective_date', null),
      ]);
      return { ...plan, inUse: (used.count ?? 0) > 0, activeMembers: active.count ?? 0 };
    }),
  );

  const today = gymToday();
  const byPlan = new Map<string, Price[]>();
  for (const price of prices.data ?? []) {
    const list = byPlan.get(price.plan_id) ?? [];
    list.push({ amount: price.amount, valid_from: price.valid_from });
    byPlan.set(price.plan_id, list);
  }

  const rows = counted.map((plan) => {
    const list = byPlan.get(plan.id) ?? [];
    const current = [...list].reverse().find((p) => p.valid_from <= today);
    const next = list.find((p) => p.valid_from > today);
    return { ...plan, current, next };
  });
  const targets = rows
    .filter((p) => p.active)
    .map((p) => ({
      id: p.id,
      name: p.name,
      // La cuota de cada socio toma el precio vigente en su fecha: si hay uno programado, se avisa también.
      price: p.current
        ? `${formatMoney(p.current.amount)} ${periodLabel(p.period_unit, p.period_count)}` +
          (p.next
            ? `; desde el ${p.next.valid_from.slice(8, 10)}/${p.next.valid_from.slice(5, 7)}, ${formatMoney(p.next.amount)}`
            : '')
        : null,
    }));

  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Planes</h1>
        <p className="text-sm text-muted-foreground">
          Con “Editar” cambiás el nombre, la duración (si nunca tuvo socios) y el precio desde hoy. Un plan que nunca
          usó nadie se puede borrar; si ya tuvo socios, desactivalo y deja de aparecer en las altas nuevas.
        </p>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Tus planes</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no creaste ninguno.</p>
        ) : (
          // relative: el sr-only de la cabecera es absoluto; sin esto estira la página en el celular.
          <div className="relative overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm max-lg:block lg:min-w-[640px]">
              <thead className="max-lg:sr-only">
                <tr className="border-b bg-muted text-left">
                  <th className="p-3">Plan</th>
                  <th className="whitespace-nowrap p-3 text-right">Precio vigente</th>
                  <th className="p-3">Próximo</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="max-lg:block">
                {rows.map((plan) => (
                  <tr
                    key={plan.id}
                    className="border-b last:border-0 max-lg:grid max-lg:grid-cols-2 max-lg:gap-3 max-lg:p-4 max-lg:[&>td]:p-0"
                  >
                    <td className="min-w-0 p-3 wrap-anywhere lg:min-w-36">
                      <Link
                        href={`/panel/${slug}/planes/${plan.id}`}
                        className="font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {plan.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {periodLabel(plan.period_unit, plan.period_count)}
                      </span>
                    </td>
                    <td className="min-w-0 p-3 wrap-anywhere tabular-nums max-lg:row-start-2 lg:text-right">
                      <span aria-hidden className="block text-xs text-muted-foreground lg:hidden">
                        Precio vigente
                      </span>
                      {plan.current ? formatMoney(plan.current.amount) : '—'}
                    </td>
                    <td className="min-w-0 p-3 wrap-anywhere max-lg:row-start-2">
                      <span aria-hidden className="block text-xs text-muted-foreground lg:hidden">
                        Próximo precio
                      </span>
                      {plan.next ? (
                        <>
                          <span className="block tabular-nums">{formatMoney(plan.next.amount)}</span>
                          <span className="block text-xs text-muted-foreground">
                            desde {plan.next.valid_from.slice(8, 10)}/{plan.next.valid_from.slice(5, 7)}
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="p-3 max-lg:col-start-2 max-lg:row-start-1 max-lg:text-right">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${plan.active ? 'bg-accent' : 'bg-muted text-muted-foreground'}`}
                      >
                        <span aria-hidden>{plan.active ? '●' : '○'}</span>
                        {plan.active ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="min-w-0 p-3 max-lg:col-span-full">
                      <div className="flex flex-wrap items-start gap-2 lg:justify-end max-lg:[&_button]:min-h-11">
                        <Link
                          href={`/panel/${slug}/planes/${plan.id}`}
                          aria-label={`Editar ${plan.name}`}
                          className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Editar
                        </Link>
                        <PlanRowActions
                          gymId={gym.gym_id}
                          slug={slug}
                          plan={{ id: plan.id, name: plan.name, description: plan.description, active: plan.active }}
                          inUse={plan.inUse}
                          activeMembers={plan.activeMembers}
                          targets={targets.filter((t) => t.id !== plan.id)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Crear un plan</h2>
        <CreatePlanForm gymId={gym.gym_id} slug={slug} />
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Aumento programado</h2>
        <p className="text-xs text-muted-foreground">
          Se aplica desde la fecha que elijas. Los socios con plan activo reciben el aviso.
        </p>
        {canUse(gymPlan, 'scheduled_price_increases') ? (
          <IncreaseForm
            gymId={gym.gym_id}
            slug={slug}
            plans={rows.map((p) => ({ id: p.id, name: p.name }))}
            today={today}
          />
        ) : (
          <PlanGate plan={gymPlan} feature="scheduled_price_increases" slug={slug} isOwner />
        )}
      </section>
    </div>
  );
}

function periodLabel(unit: string, count: number) {
  const [one, many] = unit === 'month' ? ['mes', 'meses'] : unit === 'week' ? ['semana', 'semanas'] : ['día', 'días'];
  return count === 1 ? `por ${one}` : `cada ${count} ${many}`;
}
