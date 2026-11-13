import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatDateTime } from '@gymbros/core';
import { BetaBadge } from '@/components/beta-badge';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { ThresholdsForm, type Thresholds } from './thresholds-form';

export const metadata: Metadata = { title: 'Alertas de caja' };

type Alert = {
  id: string;
  kind: 'voids_by_staff' | 'big_discount' | 'late_void';
  staff_user_id: string | null;
  source_id: string;
  metric: number;
  window_days: number | null;
  created_at: string;
};

const DEFAULTS: Thresholds = { void_count: 3, void_days: 7, discount_percent: 30, late_days: 7 };
const DAY_MS = 24 * 60 * 60 * 1000;
const since90Days = () => new Date(Date.now() - 90 * DAY_MS).toISOString();

export default async function CashAlertsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const plan = await getGymPlan(gym.gym_id);
  const heading = (
    <h1 className="flex items-center gap-2 text-2xl font-semibold">
      Alertas de caja {plan?.features.cash_alerts?.beta && <BetaBadge />}
    </h1>
  );
  // Sin la función (bajó de Max) se siguen viendo las alertas viejas: solo se bloquean los umbrales.
  const enabled = canUse(plan, 'cash_alerts');

  const supabase = await createClient();
  const [settings, alertsRes] = await Promise.all([
    supabase
      .from('gym_cash_alert_settings')
      .select('void_count, void_days, discount_percent, late_days')
      .eq('gym_id', gym.gym_id)
      .maybeSingle(),
    supabase
      .from('cash_alerts')
      .select('id, kind, staff_user_id, source_id, metric, window_days, created_at')
      .eq('gym_id', gym.gym_id)
      .gte('created_at', since90Days())
      .order('created_at', { ascending: false })
      .limit(200),
  ]);
  const alerts = (alertsRes.data ?? []) as Alert[];
  const thresholds = settings.data ?? DEFAULTS;

  // Nombres del staff y del socio de la cuota o del cobro: es la pantalla del dueño, no un email.
  const staffIds = [...new Set(alerts.flatMap((a) => (a.staff_user_id ? [a.staff_user_id] : [])))];
  const invoiceIds = alerts.filter((a) => a.kind === 'big_discount').map((a) => a.source_id);
  const paymentIds = alerts.filter((a) => a.kind === 'late_void').map((a) => a.source_id);
  const [profiles, invoices, payments] = await Promise.all([
    staffIds.length ? supabase.from('profiles').select('user_id, display_name').in('user_id', staffIds) : null,
    invoiceIds.length ? supabase.from('invoices').select('id, gym_member_id').in('id', invoiceIds) : null,
    paymentIds.length ? supabase.from('payments').select('id, gym_member_id').in('id', paymentIds) : null,
  ]);
  const memberOf = new Map<string, string>(
    [...(invoices?.data ?? []), ...(payments?.data ?? [])].map((row) => [row.id, row.gym_member_id]),
  );
  const memberIds = [...new Set(memberOf.values())];
  const members = memberIds.length
    ? await supabase.from('gym_members').select('id, display_name').in('id', memberIds)
    : null;
  const staffName = new Map((profiles?.data ?? []).map((p) => [p.user_id, p.display_name]));
  const memberName = new Map((members?.data ?? []).map((m) => [m.id, m.display_name]));
  const who = (id: string | null) => (id && staffName.get(id)) || 'Alguien del equipo';

  function member(sourceId: string) {
    const id = memberOf.get(sourceId);
    const name = id ? memberName.get(id) : undefined;
    if (!id || !name) return <>un socio</>;
    return (
      <Link className="underline underline-offset-4" href={`/panel/${slug}/socios/${id}`}>
        {name}
      </Link>
    );
  }

  function text(alert: Alert) {
    switch (alert.kind) {
      case 'voids_by_staff':
        return `${who(alert.staff_user_id)} anuló ${alert.metric} cobros en ${alert.window_days ?? thresholds.void_days} días.`;
      case 'big_discount':
        return (
          <>
            Una cuota de {member(alert.source_id)} tiene descuentos por el {alert.metric} %. El último lo cargó{' '}
            {who(alert.staff_user_id)}.
          </>
        );
      case 'late_void':
        return (
          <>
            {who(alert.staff_user_id)} anuló un cobro {alert.metric} días después de registrarlo (
            {member(alert.source_id)}).
          </>
        );
    }
  }

  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          Son patrones para revisar, no acusaciones: puede haber una buena razón. Hablalo con tu equipo. Las alertas no
          bloquean nada.
        </p>
      </div>

      {(enabled || alertsRes.error || alerts.length > 0) && (
        <section className="grid gap-2" aria-labelledby="alertas-lista">
          <h2 id="alertas-lista" className="text-base font-semibold">
            Últimos 90 días
          </h2>
          {alertsRes.error ? (
            <p role="alert" className="text-sm text-destructive">
              No pudimos traer las alertas. Recargá la página para probar de nuevo.
            </p>
          ) : alerts.length === 0 ? (
            <p className="inline-flex items-center gap-2 text-sm text-success">
              <CheckCircle2 aria-hidden className="size-4" />
              No hay nada para revisar.
            </p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {alerts.map((alert) => (
                <li key={alert.id} className="flex gap-3 rounded-lg border p-3">
                  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span className="grid gap-1">
                    <span>{text(alert)}</span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(alert.created_at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="grid gap-3" aria-labelledby="alertas-umbrales">
        <h2 id="alertas-umbrales" className="text-base font-semibold">
          Umbrales
        </h2>
        {!enabled ? (
          <PlanGate plan={plan} feature="cash_alerts" slug={slug} isOwner />
        ) : settings.error ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos traer los umbrales. Recargá la página para probar de nuevo.
          </p>
        ) : (
          <ThresholdsForm gymId={gym.gym_id} values={thresholds} />
        )}
      </section>
    </div>
  );
}
