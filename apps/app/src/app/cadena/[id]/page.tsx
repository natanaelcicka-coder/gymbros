import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Banknote,
  Clock,
  Download,
  Minus,
  ScanLine,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatDate, formatMoney, gymToday } from '@gymbros/core';
import { chainPeriod } from '@/lib/chain-period';
import { createClient } from '@/lib/supabase/server';
import { getChain, type ChainReport } from '@/server/chains';
import { CompareTable } from './compare-table';

export const metadata: Metadata = { title: 'Cadena' };

const pill = 'inline-flex min-h-11 items-center rounded-full border px-3 text-sm';

function Kpi({
  icon: Icon,
  label,
  value,
  danger,
  children,
}: {
  icon: typeof Users;
  label: string;
  value: React.ReactNode;
  danger?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 text-card-foreground">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Icon aria-hidden className="size-4" />
        {label}
      </h2>
      <p className={`mt-3 text-2xl font-black tabular-nums tracking-tight ${danger ? 'text-destructive' : ''}`}>
        {value}
      </p>
      {children && (
        // mt-auto: el pie queda abajo aunque las tarjetas de la fila tengan alturas distintas.
        <div className="mt-auto pt-3">
          <div className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">{children}</div>
        </div>
      )}
    </section>
  );
}

/** Diferencia de una cantidad (no plata) contra el período anterior: ícono + texto, nunca solo color. */
function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return <span>Sin datos del período anterior</span>;
  const diff = now - before;
  const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
  return (
    <span className="flex items-center gap-1">
      <Icon aria-hidden className="size-3.5" />
      {diff === 0
        ? 'Igual que el período anterior'
        : `${diff > 0 ? '+' : ''}${diff} contra el período anterior (${before})`}
    </span>
  );
}

export default async function ChainSummaryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ desde?: string; hasta?: string }>;
}) {
  const { id } = await params;
  const { desde, hasta } = await searchParams;
  const period = chainPeriod(desde, hasta, gymToday());

  const supabase = await createClient();
  const [chain, current, previous] = await Promise.all([
    getChain(id),
    supabase.rpc('chain_report', { p_chain_id: id, p_from: period.from, p_to: period.to }),
    supabase.rpc('chain_report', { p_chain_id: id, p_from: period.previous.from, p_to: period.previous.to }),
  ]);
  const report = current.error ? null : (current.data as unknown as ChainReport | null);
  const before = previous.error ? null : (previous.data as unknown as ChainReport | null);
  const t = report?.totals;
  const p = before?.totals;

  const base = `/cadena/${id}`;
  const query = `desde=${period.from}&hasta=${period.to}`;
  const noMoneyText =
    report?.role === 'supervisor'
      ? 'Tu rol de supervisor no ve cobros.'
      : 'Ningún gimnasio comparte sus cobros con la cadena.';
  const partial =
    t && t.money_gym_count > 0 && t.money_gym_count < t.gym_count
      ? `Suma ${t.money_gym_count} de ${t.gym_count} gimnasios (los que comparten cobros).`
      : null;
  const money = (value: string | null | undefined) =>
    value === null || value === undefined ? (
      <span className="text-base font-semibold text-muted-foreground">No compartido</span>
    ) : (
      formatMoney(value)
    );

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Resumen</h1>
        <p className="text-sm text-muted-foreground">
          Del {formatDate(period.from)} al {formatDate(period.to)}, comparado con el {formatDate(period.previous.from)}{' '}
          al {formatDate(period.previous.to)}.
        </p>
      </div>

      {period.invalid && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl border bg-card p-4 text-sm">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          El rango tiene que ser de hasta 366 días y el desde antes del hasta. Te mostramos este mes.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <Link
          href={base}
          aria-current={period.preset === 'this_month' ? 'true' : undefined}
          className={`${pill} ${period.preset === 'this_month' ? 'bg-foreground font-bold text-background' : 'hover:bg-muted'}`}
        >
          Este mes
        </Link>
        <Link
          href={`${base}?desde=${period.previousMonth.from}&hasta=${period.previousMonth.to}`}
          aria-current={period.preset === 'previous_month' ? 'true' : undefined}
          className={`${pill} ${period.preset === 'previous_month' ? 'bg-foreground font-bold text-background' : 'hover:bg-muted'}`}
        >
          Mes anterior
        </Link>
        <form
          method="get"
          className="grid w-full min-w-0 items-end gap-2 text-sm min-[360px]:grid-cols-2 lg:w-auto lg:grid-cols-[1fr_1fr_auto]"
        >
          <label className="grid min-w-0 gap-1">
            Desde
            <input
              name="desde"
              type="date"
              defaultValue={period.from}
              className="h-11 w-full min-w-0 rounded-md border px-2"
            />
          </label>
          <label className="grid min-w-0 gap-1">
            Hasta
            <input
              name="hasta"
              type="date"
              defaultValue={period.to}
              className="h-11 w-full min-w-0 rounded-md border px-2"
            />
          </label>
          <button
            type="submit"
            className="col-span-full min-h-11 rounded-md border px-3 font-semibold hover:bg-muted lg:col-auto"
          >
            Ver período
          </button>
        </form>
        <span className="text-xs text-muted-foreground">Hasta 366 días.</span>
      </div>

      {!report || !t ? (
        <p role="alert" className="rounded-2xl border bg-card p-5 text-sm text-destructive">
          No pudimos armar el resumen de la cadena. Probá de nuevo.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi icon={Users} label="Socios activos (hoy)" value={t.active_members}>
              <span>
                En {t.gym_count} {t.gym_count === 1 ? 'gimnasio' : 'gimnasios'} · +{t.new_members}{' '}
                {t.new_members === 1 ? 'alta' : 'altas'} · {t.ended_memberships}{' '}
                {t.ended_memberships === 1 ? 'baja' : 'bajas'}
              </span>
            </Kpi>
            <Kpi icon={Banknote} label="Cobrado en el período" value={money(t.collected)}>
              {t.collected === null ? (
                <span>{noMoneyText}</span>
              ) : (
                <>
                  <span>Período anterior: {p?.collected ? formatMoney(p.collected) : 'sin datos'}</span>
                  {partial && <span>{partial}</span>}
                </>
              )}
            </Kpi>
            <Kpi icon={Clock} label="Pendiente (hoy)" value={money(t.pending_total)}>
              {t.pending_total === null ? <span>{noMoneyText}</span> : partial && <span>{partial}</span>}
            </Kpi>
            <Kpi
              icon={TriangleAlert}
              label="Vencido (hoy)"
              value={money(t.overdue_total)}
              danger={t.overdue_total !== null && t.overdue_members > 0}
            >
              <span>
                {t.overdue_members === 0
                  ? 'Nadie debe cuotas'
                  : `${t.overdue_members} ${t.overdue_members === 1 ? 'socio debe' : 'socios deben'}`}
              </span>
            </Kpi>
            <Kpi icon={UserPlus} label="Altas del período" value={t.new_members}>
              <Delta now={t.new_members} before={p?.new_members} />
            </Kpi>
            <Kpi icon={ScanLine} label="Asistencias del período" value={t.checkins}>
              <Delta now={t.checkins} before={p?.checkins} />
            </Kpi>
          </div>

          <section aria-labelledby="compare" className="grid min-w-0 grid-cols-1 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="compare" className="text-lg font-bold">
                Comparar gimnasios
              </h2>
              {report.gyms.length > 0 && (
                <a
                  href={`${base}/exportar?${query}`}
                  download
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Download aria-hidden className="size-4" />
                  Descargar CSV
                </a>
              )}
            </div>
            {report.gyms.length === 0 ? (
              <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">
                Todavía no ves ningún gimnasio de la cadena.
              </p>
            ) : (
              <CompareTable
                rows={report.gyms}
                myGyms={(chain?.gyms ?? []).filter((g) => g.is_my_gym).map((g) => g.slug)}
              />
            )}
            <p className="text-xs text-muted-foreground">
              Solo números, sin datos de socios. &quot;No compartido&quot;: el gimnasio comparte solo los números de
              socios{report.role === 'supervisor' ? ', o tu rol no ve cobros' : ''}.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
