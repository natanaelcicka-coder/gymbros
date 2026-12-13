import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime, formatMoney, gymToday, promoCodeSchema } from '@gymbros/core';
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
import { UsageBar } from '@/components/usage-bar';
import { ERROR_MESSAGES } from '@/lib/errors';
import { canUse } from '@/lib/gym-plan';
import { discountActive, planTooSmallReason } from '@/lib/saas-plan';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { PlanPicker, PromoForm, type PlanOption } from './plan-forms';

export const metadata: Metadata = { title: 'Plan de GymBrOS' };

type Plan = {
  code: string;
  name: string;
  max_active_members: number | null;
  max_branches: number | null;
  max_staff: number | null;
  monthly_price: string;
};

const STATUS: Record<string, string> = {
  trialing: 'En prueba',
  active: 'Al día',
  past_due: 'Pago pendiente',
  suspended: 'Suspendida',
  cancelled: 'Cancelada',
};

// Estados de la vista saas_invoice_balances: los calcula Postgres con los pagos registrados.
const INVOICE_STATUS: Record<string, string> = {
  open: 'Emitida',
  partial: 'Pago parcial',
  paid: 'Pagada',
  void: 'Anulada',
};

const METHOD: Record<string, string> = {
  transfer: 'Transferencia',
  cash: 'Efectivo',
  mercadopago: 'Mercado Pago',
  other: 'Otro',
};

/** Por qué no se aplicó el código del alta: solo códigos PROMO_* conocidos (el motivo viene en la URL). */
function signupPromoError(reason: string | undefined) {
  const known = reason?.startsWith('PROMO_') && Object.hasOwn(ERROR_MESSAGES, reason) ? ERROR_MESSAGES[reason] : null;
  return known
    ? `No pudimos aplicar el código del alta: ${known}`
    : 'No pudimos aplicar el código. Probá de nuevo acá.';
}

export default async function GymPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ promo?: string; codigo?: string; motivo?: string }>;
}) {
  const { slug } = await params;
  const { promo, codigo, motivo } = await searchParams;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [access, subscription, plans, branches, staff, invoices, payments, gymPlan] = await Promise.all([
    getGymAccess(gym.gym_id),
    supabase
      .from('gym_saas_subscriptions')
      .select('plan_code, status, trial_ends_on, current_period_end, price_override')
      .eq('gym_id', gym.gym_id)
      .maybeSingle(),
    supabase
      .from('saas_plans')
      .select('code, name, max_active_members, max_branches, max_staff, monthly_price')
      .order('sort_order'),
    // Lo mismo que cuenta choose_saas_plan para decir si un plan le alcanza.
    supabase
      .from('gym_branches')
      .select('id', { count: 'exact', head: true })
      .eq('gym_id', gym.gym_id)
      .eq('active', true),
    supabase
      .from('gym_staff')
      .select('user_id', { count: 'exact', head: true })
      .eq('gym_id', gym.gym_id)
      .eq('status', 'active'),
    // La vista suma los pagos (security_invoker: el dueño solo ve las facturas de su gimnasio).
    supabase
      .from('saas_invoice_balances')
      .select('invoice_id, period_start, period_end, due_date, amount, status')
      .eq('gym_id', gym.gym_id)
      .order('period_start', { ascending: false })
      .limit(12),
    supabase
      .from('saas_payments')
      .select('id, paid_at, amount, method')
      .eq('gym_id', gym.gym_id)
      .order('paid_at', { ascending: false })
      .limit(12),
    getGymPlan(gym.gym_id),
  ]);
  const seats = gymPlan?.limits.staff;
  const exports = canUse(gymPlan, 'csv_export') ? gymPlan?.limits.csv_exports_today : undefined;

  const today = gymToday();
  const sub = subscription.data;
  const activePlans = (plans.data as Plan[] | null) ?? [];
  const plan = activePlans.find((item) => item.code === sub?.plan_code) ?? null;
  // Los límites son los del plan efectivo (my_gym_plan): en cortesía es el plan regalado, no el propio.
  const limit = gymPlan ? gymPlan.limits.members.max : (plan?.max_active_members ?? null);
  const limitPlan = gymPlan?.plan_name ?? plan?.name;
  // La base ya resolvió si la cortesía está vigente: acá no se comparan fechas.
  const courtesyUntil = access?.courtesy_until ? formatDate(access.courtesy_until) : null;
  const members = access?.active_members ?? 0;
  const trialing = sub?.status === 'trialing';
  const usage = { members, branches: branches.count ?? 0, staff: staff.count ?? 0 };
  const options: PlanOption[] = activePlans.map((item) => {
    const current = item.code === sub?.plan_code;
    return {
      code: item.code,
      name: item.name,
      members:
        item.max_active_members === null
          ? 'Socios activos sin límite'
          : `Hasta ${item.max_active_members} socios activos`,
      branches:
        item.max_branches === null
          ? 'Sedes sin límite'
          : `${item.max_branches} ${item.max_branches === 1 ? 'sede' : 'sedes'}`,
      price: Number(item.monthly_price) > 0 ? `${formatMoney(item.monthly_price)} por mes` : null,
      current,
      choosable: !current || trialing,
      tooSmall: planTooSmallReason(item, usage, plan, trialing),
    };
  });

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
              {courtesyUntil
                ? `sin cargo hasta el ${courtesyUntil}`
                : plan
                  ? `${formatMoney(sub?.price_override ?? plan.monthly_price)} por mes`
                  : ''}
            </span>
          </div>
          {courtesyUntil && (
            <span className="text-muted-foreground">
              Cortesía: tenés el plan {access?.plan_name} hasta el {courtesyUntil}, sin cargo. Después seguís en tu plan{' '}
              {plan?.name ?? access?.base_plan_name}.
            </span>
          )}
          {trialing && sub?.trial_ends_on && (
            <span className="text-muted-foreground">
              Prueba hasta el {formatDate(sub.trial_ends_on)}. Si no elegís un plan, pasás al plan Gratis.
            </span>
          )}
          {access && discountActive(access, today) && access.discount_until && (
            <span className="text-muted-foreground">
              Tenés {access.discount_percent} % de descuento en tus facturas hasta el{' '}
              {formatDate(access.discount_until)}.
            </span>
          )}
          {sub?.current_period_end && (
            <span className="text-muted-foreground">Período actual hasta el {formatDate(sub.current_period_end)}.</span>
          )}
          <span>¿Dudas? Escribinos a {SUPPORT_EMAIL}.</span>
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
          <UsageBar
            used={members}
            max={limit}
            label="Socios activos contra el límite del plan"
            nearText={`Estás cerca del límite de ${limit} socios activos del plan ${limitPlan}. Pasate al plan siguiente para sumar más.`}
            overText={`Tenés más socios activos de los que permite el plan ${limitPlan}. Elegí un plan más grande.`}
          />
        </CardContent>
      </Card>

      {seats && (
        <Card>
          <CardHeader>
            <CardTitle>Equipo</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <span>
              {seats.max === null
                ? `${seats.used} ${seats.used === 1 ? 'persona' : 'personas'} · sin tope`
                : `${seats.used} de ${seats.max} personas del equipo (cuentan las invitaciones pendientes)`}
            </span>
            <UsageBar
              used={seats.used}
              max={seats.max}
              label="Personas del equipo contra el límite del plan"
              nearText={`Estás cerca del límite de ${seats.max} personas del plan ${limitPlan}.`}
            />
          </CardContent>
        </Card>
      )}

      {exports && exports.max !== null && (
        <Card>
          <CardHeader>
            <CardTitle>Exportaciones de hoy</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <span>
              {exports.used} de {exports.max} exportaciones CSV
            </span>
            <UsageBar
              used={exports.used}
              max={exports.max}
              label="Exportaciones de hoy contra el límite del plan"
              nearText={`Estás cerca del límite de ${exports.max} exportaciones por día del plan ${limitPlan}.`}
            />
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="choose-plan" className="grid gap-3">
        <div className="grid gap-1">
          <h2 id="choose-plan" className="text-lg font-semibold">
            Elegí tu plan
          </h2>
          <p className="text-sm text-muted-foreground">
            El cambio es inmediato. No se cobra online: el equipo de GymBrOS te manda la factura.
          </p>
        </div>
        <PlanPicker gymId={gym.gym_id} slug={slug} plans={options} />
      </section>

      <PromoForm
        gymId={gym.gym_id}
        slug={slug}
        defaultCode={promoCodeSchema.safeParse(codigo ?? '').data ?? ''}
        signupError={promo === 'error' ? signupPromoError(motivo) : null}
      />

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
                {/* Las columnas de una vista vienen tipadas como opcionales, aunque en la tabla son obligatorias. */}
                {(invoices.data ?? []).map((invoice) => (
                  <TableRow key={invoice.invoice_id}>
                    {/* En dos renglones: así las cuatro columnas entran en el celular sin deslizar. */}
                    <TableCell>
                      <span className="block">{formatDate(invoice.period_start ?? '')} –</span>
                      <span className="block">{formatDate(invoice.period_end ?? '')}</span>
                    </TableCell>
                    <TableCell>{formatDate(invoice.due_date ?? '')}</TableCell>
                    <TableCell className="tabular-nums">{formatMoney(invoice.amount ?? 0)}</TableCell>
                    <TableCell>{INVOICE_STATUS[invoice.status ?? ''] ?? '—'}</TableCell>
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
