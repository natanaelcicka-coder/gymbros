import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime, formatMoney } from '@gymbros/core';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@gymbros/ui';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Plan de GymBrOS' };

type Access = {
  status: string;
  subscription_status: string | null;
  plan_code: string | null;
  period_end: string | null;
  active_members: number;
  writable: boolean;
};

type Plan = {
  code: string;
  name: string;
  max_active_members: number | null;
  max_branches: number | null;
  monthly_price: string;
};

const STATUS: Record<string, string> = {
  trialing: 'En prueba',
  active: 'Al día',
  past_due: 'Pago pendiente',
  suspended: 'Suspendida',
  cancelled: 'Cancelada',
};

const METHOD: Record<string, string> = {
  transfer: 'Transferencia',
  cash: 'Efectivo',
  mercadopago: 'Mercado Pago',
  other: 'Otro',
};

export default async function GymPlanPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [accessResult, subscription, plans, invoices, payments] = await Promise.all([
    supabase.rpc('my_gym_access', { p_gym_id: gym.gym_id }),
    supabase
      .from('gym_saas_subscriptions')
      .select('plan_code, status, trial_ends_on, current_period_end, price_override')
      .eq('gym_id', gym.gym_id)
      .maybeSingle(),
    supabase
      .from('saas_plans')
      .select('code, name, max_active_members, max_branches, monthly_price')
      .order('sort_order'),
    supabase
      .from('saas_invoices')
      .select('id, period_start, period_end, due_date, amount, voided_at')
      .eq('gym_id', gym.gym_id)
      .order('period_start', { ascending: false })
      .limit(12),
    supabase
      .from('saas_payments')
      .select('id, paid_at, amount, method')
      .eq('gym_id', gym.gym_id)
      .order('paid_at', { ascending: false })
      .limit(12),
  ]);

  const access = accessResult.data as unknown as Access | null;
  const sub = subscription.data;
  const plan = (plans.data ?? []).find((item) => item.code === sub?.plan_code) ?? null;
  const activePlans = (plans.data as Plan[] | null) ?? [];
  const limit = plan?.max_active_members ?? null;
  const members = access?.active_members ?? 0;
  const percent = limit ? Math.min(100, Math.round((members / limit) * 100)) : null;
  const nearLimit = limit !== null && members >= Math.ceil(limit * 0.9);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Plan de GymBrOS</h1>
        <p className="text-sm text-muted-foreground">
          Lo que GymBrOS te cobra por el gimnasio. Los cobros a tus socios{' '}
          <span className="text-highlight">no pasan por acá</span>.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tu plan</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{plan?.name ?? 'Sin plan asignado'}</span>
            <span className="text-muted-foreground">
              {STATUS[sub?.status ?? ''] ?? sub?.status ?? '—'} ·{' '}
              {plan ? `${formatMoney(sub?.price_override ?? plan.monthly_price)} por mes` : ''}
            </span>
          </div>
          {sub?.trial_ends_on && (
            <span className="text-muted-foreground">Prueba hasta el {formatDate(sub.trial_ends_on)}.</span>
          )}
          {sub?.current_period_end && (
            <span className="text-muted-foreground">Período actual hasta el {formatDate(sub.current_period_end)}.</span>
          )}
          <span>Para cambiar de plan escribinos a {SUPPORT_EMAIL}.</span>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Socios activos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <span>
            {members} {limit ? `de ${limit}` : 'socios'} {limit ? 'del plan' : '· sin límite'}
          </span>
          {percent !== null && (
            <div
              className="h-2 w-full overflow-hidden rounded bg-secondary"
              role="progressbar"
              aria-valuenow={members}
              aria-valuemin={0}
              aria-valuemax={limit ?? 0}
              aria-label="Socios activos contra el límite del plan"
            >
              <div className={`h-full ${nearLimit ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${percent}%` }} />
            </div>
          )}
          {nearLimit && (
            <span className="text-sm text-warning">
              Estás cerca del límite de {limit} socios activos del plan {plan?.name}. Pasate al plan siguiente para
              sumar más.
            </span>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Planes</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>Socios activos</TableHead>
                <TableHead>Sedes</TableHead>
                <TableHead>Precio por mes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activePlans.map((item) => (
                <TableRow key={item.code}>
                  <TableCell>
                    {item.name}
                    {item.code === sub?.plan_code && (
                      <span className="ml-2 text-xs text-muted-foreground">(tu plan)</span>
                    )}
                  </TableCell>
                  <TableCell>{item.max_active_members ?? 'Sin límite'}</TableCell>
                  <TableCell>{item.max_branches ?? 'Varias'}</TableCell>
                  <TableCell>{formatMoney(item.monthly_price)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Facturas de GymBrOS</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          {(invoices.data ?? []).length === 0 ? (
            <span className="text-muted-foreground">Todavía no hay facturas.</span>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Período</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead>Monto</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(invoices.data ?? []).map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell>
                      {formatDate(invoice.period_start)} – {formatDate(invoice.period_end)}
                    </TableCell>
                    <TableCell>{formatDate(invoice.due_date)}</TableCell>
                    <TableCell>{formatMoney(invoice.amount)}</TableCell>
                    <TableCell>{invoice.voided_at ? 'Anulada' : 'Emitida'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pagos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {(payments.data ?? []).length === 0 ? (
            <span className="text-muted-foreground">Todavía no registramos pagos.</span>
          ) : (
            (payments.data ?? []).map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-center gap-2">
                <span>{formatDateTime(payment.paid_at)}</span>
                <span>{formatMoney(payment.amount)}</span>
                <span className="text-muted-foreground">{METHOD[payment.method] ?? payment.method}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
