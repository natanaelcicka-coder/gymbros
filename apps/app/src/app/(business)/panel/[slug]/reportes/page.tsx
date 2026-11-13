import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatMoney, gymToday } from '@gymbros/core';
import { Card, CardContent, CardHeader, CardTitle } from '@gymbros/ui';
import { BetaBadge } from '@/components/beta-badge';
import { PlanGate } from '@/components/plan-gate';
import { ERROR_MESSAGES } from '@/lib/errors';
import { atLimit, canExport, canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Reportes' };

type Report = {
  collected: string;
  collected_by_method: Record<string, string>;
  invoiced: string;
  pending_total: string;
  overdue_total: string;
  overdue_members: number;
  overdue_rate: string | null; // % con 1 decimal (lo calcula Postgres); null sin socios activos
  new_members: number;
  ended_memberships: number;
  checkins: number;
  active_members: number;
};

// revenue_projection: montos como string (las cuentas las hace Postgres); min/max null sin 3 meses de historia.
type Projection = {
  invoiced: string;
  collected: string;
  pending: string;
  rates_percent: number[];
  min: string | null;
  max: string | null;
  imported_recently: boolean;
};

const METHOD: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  mercadopago_gym: 'Mercado Pago',
  card: 'Tarjeta',
  other: 'Otro',
};

function exportsLeftText(limit: { used: number; max: number | null } | undefined) {
  if (!limit || limit.max === null) return 'Exportaciones sin tope.';
  const left = Math.max(0, limit.max - limit.used);
  return left === 1 ? 'Te queda 1 exportación hoy.' : `Te quedan ${left} exportaciones hoy.`;
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const asText = (date: string) => date.split('-').reverse().join('/');

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ desde?: string; hasta?: string }>;
}) {
  const { slug } = await params;
  const { desde, hasta } = await searchParams;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const today = gymToday();
  const [year, month] = today.split('-').map(Number) as [number, number];
  const thisMonth = { from: `${today.slice(0, 7)}-01`, to: today };
  // Día 0 del mes en curso = último día del mes anterior.
  const prevPrefix = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
  const previousMonth = {
    from: `${prevPrefix}-01`,
    to: `${prevPrefix}-${String(new Date(Date.UTC(year, month - 1, 0)).getUTCDate()).padStart(2, '0')}`,
  };

  const from = desde && isoDate.test(desde) ? desde : thisMonth.from;
  const to = hasta && isoDate.test(hasta) ? hasta : thisMonth.to;
  const isThisMonth = from === thisMonth.from && to === thisMonth.to;
  const isPreviousMonth = from === previousMonth.from && to === previousMonth.to;

  const supabase = await createClient();
  const [{ data, error }, plan, access] = await Promise.all([
    supabase.rpc('report_summary', { p_gym_id: gym.gym_id, p_from: from, p_to: to }),
    getGymPlan(gym.gym_id),
    getGymAccess(gym.gym_id),
  ]);
  const report = data as unknown as Report | null;
  const projectionOn = canUse(plan, 'revenue_projection');
  const projectionRes = projectionOn ? await supabase.rpc('revenue_projection', { p_gym_id: gym.gym_id }) : null;
  const projection = projectionRes?.data as unknown as Projection | null | undefined;
  const exportOk = canExport(plan, access?.write_block);
  const exports = plan?.limits.csv_exports_today;

  const base = `/panel/${slug}/reportes`;

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Reportes</h1>
        <p className="text-sm text-muted-foreground">
          Del {asText(from)} al {asText(to)}.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 text-sm">
        <Link
          className={`rounded-md border px-2.5 py-1 ${isThisMonth ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
          href={base}
        >
          Este mes
        </Link>
        <Link
          className={`rounded-md border px-2.5 py-1 ${isPreviousMonth ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
          href={`${base}?desde=${previousMonth.from}&hasta=${previousMonth.to}`}
        >
          Mes pasado
        </Link>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1">
            Desde
            <input name="desde" type="date" defaultValue={from} className="h-8 rounded-md border px-2 text-sm" />
          </label>
          <label className="grid gap-1">
            Hasta
            <input name="hasta" type="date" defaultValue={to} className="h-8 rounded-md border px-2 text-sm" />
          </label>
          <button type="submit" className="h-8 rounded-md border px-3 text-sm">
            Ver
          </button>
        </form>
      </div>

      {error && <p className="text-sm text-destructive">No pudimos armar el reporte. Probá de nuevo.</p>}

      {report && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Cobrado</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                <span className="text-2xl font-semibold">{formatMoney(report.collected)}</span>
                <span className="text-xs text-muted-foreground">
                  {Object.entries(report.collected_by_method)
                    .map(([method, total]) => `${METHOD[method] ?? method}: ${formatMoney(total)}`)
                    .join(' · ') || 'sin cobros en el rango'}
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Emitido</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{formatMoney(report.invoiced)}</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Pendiente (hoy)</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{formatMoney(report.pending_total)}</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Vencido (hoy)</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                <span className="text-2xl font-semibold">{formatMoney(report.overdue_total)}</span>
                <span className="text-xs text-muted-foreground">
                  {report.overdue_members} {report.overdue_members === 1 ? 'socio' : 'socios'}
                </span>
                {report.overdue_rate !== null && (
                  <span className="text-xs text-muted-foreground">
                    {report.overdue_rate.replace('.', ',')} % de los socios activos
                  </span>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Altas</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{report.new_members}</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Bajas</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{report.ended_memberships}</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Asistencias</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{report.checkins}</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">Socios activos (hoy)</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-2xl font-semibold">{report.active_members}</span>
              </CardContent>
            </Card>
          </div>

          {!exportOk ? (
            <PlanGate plan={plan} feature="csv_export" slug={slug} isOwner />
          ) : exports && atLimit(exports.used, exports.max) ? (
            <p className="text-sm text-muted-foreground">{ERROR_MESSAGES.EXPORT_LIMIT_REACHED}</p>
          ) : (
            <div className="grid gap-2">
              <div className="flex flex-wrap gap-3 text-sm">
                <a className="rounded-md border px-3 py-2" href={`${base}/exportar?tipo=socios`} download>
                  Exportar socios (CSV)
                </a>
                <a
                  className="rounded-md border px-3 py-2"
                  href={`${base}/exportar?tipo=pagos&desde=${from}&hasta=${to}`}
                  download
                >
                  Exportar pagos del rango (CSV)
                </a>
              </div>
              <p className="text-sm text-muted-foreground">{exportsLeftText(exports)}</p>
            </div>
          )}
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            Proyección del mes {plan?.features.revenue_projection?.beta && <BetaBadge />}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          {!projectionOn ? (
            <PlanGate plan={plan} feature="revenue_projection" slug={slug} isOwner />
          ) : !projection ? (
            <p className="text-destructive">No pudimos calcular la proyección. Probá de nuevo.</p>
          ) : (
            <>
              <p>
                Emitido del mes: {formatMoney(projection.invoiced)} · Cobrado hasta hoy:{' '}
                {formatMoney(projection.collected)} · Pendiente: {formatMoney(projection.pending)}.
              </p>
              {projection.min !== null && projection.max !== null ? (
                <>
                  <p>
                    <strong>
                      Estimación: entre {formatMoney(projection.min)} y {formatMoney(projection.max)}.
                    </strong>
                  </p>
                  <p className="text-muted-foreground">Es una estimación, no una promesa.</p>
                  <details>
                    <summary className="w-fit cursor-pointer font-medium">Cómo la calculamos</summary>
                    <ol className="mt-2 grid list-decimal gap-1 pl-5 text-muted-foreground">
                      <li>Pendiente = lo emitido este mes menos lo cobrado hasta hoy.</li>
                      <li>
                        En cada uno de los últimos 3 meses miramos qué parte de lo pendiente a esta misma altura del mes
                        se terminó cobrando:{' '}
                        {new Intl.ListFormat('es', { type: 'conjunction' }).format(
                          projection.rates_percent.map((r) => `${r} %`),
                        )}
                        .
                      </li>
                      <li>Mínimo = cobrado + pendiente × el peor de esos porcentajes.</li>
                      <li>Máximo = cobrado + pendiente × el mejor.</li>
                    </ol>
                  </details>
                </>
              ) : (
                <p className="text-muted-foreground">
                  Todavía no hay suficiente historia para estimar. Necesitamos 3 meses cerrados con cuotas.
                </p>
              )}
              {projection.imported_recently && (
                <p className="text-muted-foreground">
                  Importaste socios hace poco: la estimación puede no ser confiable hasta que pasen unos meses.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informe al dueño</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          {canUse(plan, 'owner_report') ? (
            <>
              <p className="text-muted-foreground">Estos mismos números te llegan por email cada semana o cada mes.</p>
              <Link className="w-fit font-medium underline underline-offset-4" href={`${base}/informe`}>
                Configurar el informe
              </Link>
            </>
          ) : (
            <PlanGate plan={plan} feature="owner_report" slug={slug} isOwner />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
