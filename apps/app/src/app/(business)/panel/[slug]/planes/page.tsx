import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatMoney } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { CreatePlanForm, IncreaseForm } from './plan-forms';

export const metadata: Metadata = { title: 'Planes' };

type Price = { amount: number; valid_from: string };

export default async function PlansPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [plans, prices] = await Promise.all([
    supabase
      .from('gym_plans')
      .select('id, name, period_unit, period_count, active')
      .eq('gym_id', gym.gym_id)
      .order('name'),
    supabase.from('gym_plan_prices').select('plan_id, amount, valid_from').eq('gym_id', gym.gym_id).order('valid_from'),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const byPlan = new Map<string, Price[]>();
  for (const price of prices.data ?? []) {
    const list = byPlan.get(price.plan_id) ?? [];
    list.push({ amount: price.amount, valid_from: price.valid_from });
    byPlan.set(price.plan_id, list);
  }

  const rows = (plans.data ?? []).map((plan) => {
    const list = byPlan.get(plan.id) ?? [];
    const current = [...list].reverse().find((p) => p.valid_from <= today);
    const next = list.find((p) => p.valid_from > today);
    return { ...plan, current, next };
  });

  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Planes</h1>
        <p className="text-sm text-muted-foreground">Los precios no se editan: se agrega uno nuevo con fecha.</p>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Tus planes</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no creaste ninguno.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">Plan</th>
                <th className="p-2">Precio vigente</th>
                <th className="p-2">Próximo</th>
                <th className="p-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((plan) => (
                <tr key={plan.id} className="border-b">
                  <td className="p-2">
                    {plan.name}
                    <span className="ml-2 text-xs text-muted-foreground">
                      cada {plan.period_count}{' '}
                      {plan.period_unit === 'month' ? 'mes(es)' : plan.period_unit === 'week' ? 'semana(s)' : 'día(s)'}
                    </span>
                  </td>
                  <td className="p-2">{plan.current ? formatMoney(plan.current.amount) : '—'}</td>
                  <td className="p-2">
                    {plan.next
                      ? `${formatMoney(plan.next.amount)} desde ${plan.next.valid_from.slice(8, 10)}/${plan.next.valid_from.slice(5, 7)}`
                      : '—'}
                  </td>
                  <td className="p-2">{plan.active ? 'activo' : 'inactivo'}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
        <IncreaseForm
          gymId={gym.gym_id}
          slug={slug}
          plans={rows.map((p) => ({ id: p.id, name: p.name }))}
          today={today}
        />
      </section>
    </div>
  );
}
