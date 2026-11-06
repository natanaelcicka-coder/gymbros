import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatMoney } from '@gymbros/core';
import { requirePlatformStaff } from '@/server/guard';
import { GymActions } from './gym-actions';

export const metadata: Metadata = { title: 'Gimnasio' };

type Detail = {
  name: string;
  slug: string;
  status: string;
  plan_code: string;
  plan_name: string;
  subscription_status: string;
  trial_ends_on: string | null;
  current_period_end: string | null;
  monthly_price: string;
  price_override: string | null;
  active_members: number;
  max_active_members: number | null;
  staff_count: number;
  branch_count: number;
  invoices: { id: string; period_start: string; amount: string; status: string; due_date: string }[];
};

export default async function GymDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_gym_detail', { p_gym_id: id });
  if (error || !data) notFound();
  const gym = data as unknown as Detail;
  const plans = ((await supabase.from('saas_plans').select('code, name').order('sort_order')).data ?? []) as {
    code: string;
    name: string;
  }[];

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link className="text-sm underline" href="/gimnasios">
          ← Gimnasios
        </Link>
        <h1 className="text-2xl font-semibold">{gym.name}</h1>
        <p className="text-sm text-muted-foreground">
          /{gym.slug} · {gym.status} · {gym.plan_name} ({gym.subscription_status})
        </p>
      </div>

      <section className="grid gap-1 text-sm">
        <p>
          Socios activos: {gym.active_members}
          {gym.max_active_members ? ` de ${gym.max_active_members}` : ' (sin límite)'} · Equipo: {gym.staff_count} ·
          Sucursales: {gym.branch_count}
        </p>
        <p>
          Precio mensual: {formatMoney(gym.price_override ?? gym.monthly_price)}
          {gym.price_override && ' (precio especial)'}
        </p>
        {gym.trial_ends_on && <p>Prueba hasta: {formatDate(gym.trial_ends_on)}</p>}
        {gym.current_period_end && <p>Período hasta: {formatDate(gym.current_period_end)}</p>}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Acciones</h2>
        <p className="text-sm text-muted-foreground">
          Cada acción queda auditada y pide el código de tu app: son cambios sobre el servicio que le cobramos al
          gimnasio.
        </p>
        <GymActions gymId={id} plans={plans} status={gym.status} />
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Facturas SaaS</h2>
        {gym.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay facturas.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">Período</th>
                <th className="p-2">Vence</th>
                <th className="p-2">Monto</th>
                <th className="p-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {gym.invoices.map((invoice) => (
                <tr key={invoice.id} className="border-b">
                  <td className="p-2">{formatDate(invoice.period_start)}</td>
                  <td className="p-2">{formatDate(invoice.due_date)}</td>
                  <td className="p-2">{formatMoney(invoice.amount)}</td>
                  <td className="p-2">{invoice.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
