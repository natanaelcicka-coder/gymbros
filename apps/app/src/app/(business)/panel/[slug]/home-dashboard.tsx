import Link from 'next/link';
import {
  Banknote,
  ChartColumn,
  CheckCircle2,
  ChevronRight,
  ListChecks,
  ReceiptText,
  ScanLine,
  Search,
  TriangleAlert,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { formatDate, formatMoney, gymToday } from '@gymbros/core';
import { initials } from '@/components/avatar';
import { createClient } from '@/lib/supabase/server';

// Lo que usa el tablero de report_summary (el tipo completo está en reportes/page.tsx).
type Report = {
  collected: string;
  pending_total: string;
  overdue_total: string;
  overdue_members: number;
  new_members: number;
  ended_memberships: number;
  active_members: number;
};

type Debtor = {
  gym_member_id: string;
  display_name: string;
  overdue_total: string;
  oldest_due_date: string;
  days_overdue: number;
};

type Debtors = { overdue_total: string; members: number; items: Debtor[] };

export type Step = { label: string; href: string; done: boolean };

// Accesos del escritorio para quien no ve el tablero de plata; las páginas vuelven a chequear el rol.
const DESK_QUICK = [
  { href: '/cobros/registrar', label: 'Cobrar', hint: 'Registrá un pago', icon: Banknote, roles: ['reception'] },
  {
    href: '/socios',
    label: 'Buscar socio',
    hint: 'Por nombre o teléfono',
    icon: Search,
    roles: ['reception', 'trainer'],
  },
  { href: '/checkin', label: 'Check-in', hint: 'El QR de la recepción', icon: ScanLine, roles: ['reception'] },
];

const MONTH_SHORT = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' });
const MONTH_LONG = new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' });

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// Los últimos 6 meses del calendario del gimnasio; el actual llega hasta hoy.
function lastSixMonths(today: string) {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: 6 }, (_, i) => {
    const index = year * 12 + (month - 1) - (5 - i);
    const y = Math.floor(index / 12);
    const m = (index % 12) + 1;
    const prefix = `${y}-${String(m).padStart(2, '0')}`;
    const mid = new Date(Date.UTC(y, m - 1, 15));
    const short = MONTH_SHORT.format(mid).replace('.', '');
    return {
      from: `${prefix}-01`,
      label: short.charAt(0).toUpperCase() + short.slice(1),
      name: MONTH_LONG.format(mid),
    };
  });
}

function Card({ className = '', children, ...rest }: React.ComponentProps<'section'>) {
  return (
    <section className={`min-w-0 rounded-2xl border bg-card p-5 text-card-foreground ${className}`} {...rest}>
      {children}
    </section>
  );
}

function StepsCard({
  slug,
  steps,
  hasActivity,
  className,
}: {
  slug: string;
  steps: Step[];
  hasActivity: boolean;
  className?: string;
}) {
  const pending = steps.filter((step) => !step.done);
  if (pending.length === 0) return null;
  // aria-label y no un id: el dueño la tiene dos veces en el DOM (una por tamaño de pantalla).
  return (
    <section aria-label="Primeros pasos" className={className}>
      <details open={!hasActivity} className="group rounded-2xl border bg-card px-4">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2">
          <ListChecks aria-hidden className="size-5 text-muted-foreground" />
          <span className="flex-1 font-bold">Primeros pasos</span>
          <span className="text-xs text-muted-foreground">
            {steps.length - pending.length} de {steps.length} listos
          </span>
          <ChevronRight aria-hidden className="size-4 group-open:rotate-90" />
        </summary>
        <ol className="grid gap-1 pb-3">
          {pending.map((step) => (
            <li key={step.label}>
              <Link
                href={`/panel/${slug}${step.href}`}
                className={`flex items-center gap-3 rounded-xl px-2 py-2 text-sm hover:bg-muted ${focusRing}`}
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-brand-foreground">
                  {steps.indexOf(step) + 1}
                </span>
                <span className="flex-1">{step.label}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  valueClass = '',
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  valueClass?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex h-full flex-wrap items-center justify-between gap-x-2 gap-y-1 p-3! md:flex-col md:items-stretch md:justify-start md:gap-y-2 md:p-4!">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Icon aria-hidden className="size-4" />
        {label}
      </h2>
      <p className={`min-w-0 wrap-anywhere text-lg font-black md:text-2xl tabular-nums tracking-tight ${valueClass}`}>
        {value}
      </p>
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground md:mt-auto md:border-t md:pt-2">
        {children}
      </div>
    </Card>
  );
}

export async function HomeDashboard({
  gymId,
  gymName,
  role,
  slug,
  firstName,
  hasActivity,
  steps,
}: {
  gymId: string;
  gymName: string;
  role: string;
  slug: string;
  firstName?: string;
  hasActivity: boolean;
  steps: Step[];
}) {
  const base = `/panel/${slug}`;
  const hello = `Hola${firstName ? `, ${firstName}` : ''}`;

  if (role !== 'owner') {
    // report_summary es solo del dueño: recepción y entrenador ven accesos, sin plata.
    const quick = DESK_QUICK.filter((item) => item.roles.includes(role));
    return (
      <div className="grid gap-6">
        {/* Debajo de md el saludo y los accesos los pone page.tsx. */}
        <div className="hidden md:block">
          <h1 className="text-3xl font-black tracking-tight">{hello}</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Qué hacemos hoy en {gymName}?</p>
        </div>
        <ul className="hidden gap-4 md:grid lg:grid-cols-3">
          {quick.map((item) => (
            <li key={item.href}>
              <Link
                href={`${base}${item.href}`}
                className={`flex items-center gap-4 rounded-2xl border bg-card p-5 hover:bg-muted ${focusRing}`}
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <item.icon aria-hidden className="size-5" />
                </span>
                <span className="grid">
                  <span className="font-bold">{item.label}</span>
                  <span className="text-sm text-muted-foreground">{item.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {role === 'reception' && <StepsCard slug={slug} steps={steps} hasActivity={hasActivity} />}
      </div>
    );
  }

  const today = gymToday();
  const months = lastSixMonths(today);
  const thisMonth = months[5]!;
  const supabase = await createClient();
  const [report, history, debtorsRes] = await Promise.all([
    supabase.rpc('report_summary', { p_gym_id: gymId, p_from: thisMonth.from, p_to: today }),
    supabase.rpc('previous_month_collections', { p_gym_id: gymId }),
    supabase.rpc('list_debtors', { p_gym_id: gymId, p_limit: 5 }),
  ]);
  const current = report.error ? null : (report.data as unknown as Report | null);
  const totals = history.error ? null : (history.data as Record<string, string> | null);
  const series = months.map((m) => (m === thisMonth ? current?.collected : totals ? (totals[m.from] ?? '0') : null));
  const previous = series[4];
  const chartOk = current && totals;
  const debtors = debtorsRes.error ? null : ((debtorsRes.data as unknown as Debtors | null) ?? null);
  // Con importes largos, dos columnas evitan partir la cifra entre renglones.
  const wideAmounts =
    current &&
    [current.collected, current.pending_total, current.overdue_total].some((value) => formatMoney(value).length > 13);

  // atajo: el monto se pasa a número solo para la altura en px de la barra (presentación, no cuentas de plata).
  const amounts = series.map((amount) => Number(amount ?? 0));
  const max = Math.max(...amounts);
  const barHeight = (value: number) => (max > 0 ? Math.max(4, Math.round((value / max) * 180)) : 4);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 md:gap-6">
      <div className="hidden md:block">
        <h1 className="text-3xl font-black tracking-tight">Resumen del mes</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {gymName} · {thisMonth.name} de {thisMonth.from.slice(0, 4)}
        </p>
      </div>

      {/* En el celular, el onboarding va antes que los números (que con el gimnasio vacío están en cero). */}
      <StepsCard slug={slug} steps={steps} hasActivity={hasActivity} className="md:hidden" />

      {!current ? (
        <p role="alert" className="rounded-2xl border bg-card p-5 text-sm text-destructive">
          No pudimos traer los números del mes. Probá de nuevo.
        </p>
      ) : (
        <ul
          aria-label="Números del mes"
          className={`grid grid-cols-1 gap-2 md:gap-3 lg:grid-cols-2 ${wideAmounts ? '' : 'xl:grid-cols-4'}`}
        >
          <li>
            <Kpi icon={Users} label="Socios activos" value={String(current.active_members)}>
              <span>En {thisMonth.name}</span>
              <span className="rounded-full bg-secondary px-2 py-0.5 font-bold text-foreground">
                +{current.new_members} {current.new_members === 1 ? 'alta' : 'altas'} · {current.ended_memberships}{' '}
                {current.ended_memberships === 1 ? 'baja' : 'bajas'}
              </span>
            </Kpi>
          </li>
          <li>
            <Kpi icon={Banknote} label={`Cobrado en ${thisMonth.name}`} value={formatMoney(current.collected)}>
              <span>{previous ? `Mes pasado: ${formatMoney(previous)}` : 'Sin datos del mes pasado'}</span>
            </Kpi>
          </li>
          <li className="max-md:order-last">
            <Kpi icon={ReceiptText} label="Saldo pendiente" value={formatMoney(current.pending_total)}>
              <span>Incluye lo vencido</span>
            </Kpi>
          </li>
          <li>
            <Kpi
              icon={TriangleAlert}
              label="Cuotas vencidas"
              value={formatMoney(current.overdue_total)}
              valueClass={current.overdue_members > 0 ? 'text-destructive' : ''}
            >
              <span>
                {current.overdue_members === 0
                  ? 'Nadie debe cuotas'
                  : `${current.overdue_members} ${current.overdue_members === 1 ? 'socio debe' : 'socios deben'}`}
              </span>
              {/* En el celular, toque de 44 px sin agrandar el pie (el margen negativo compensa). */}
              <Link
                href={`${base}/morosos`}
                className={`font-bold text-foreground underline underline-offset-4 max-md:-my-3.5 max-md:inline-flex max-md:min-h-11 max-md:items-center ${focusRing}`}
              >
                Ver morosos
              </Link>
            </Kpi>
          </li>
        </ul>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card aria-labelledby="home-chart" className="grid gap-4">
          <h2 id="home-chart" className="flex items-center gap-2 text-base font-bold">
            <ChartColumn aria-hidden className="size-5 text-muted-foreground" />
            Cobros de los últimos 6 meses
          </h2>
          {!chartOk ? (
            <p role="alert" className="text-sm text-destructive">
              No pudimos armar el gráfico. Probá de nuevo.
            </p>
          ) : max === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no hay cobros registrados en estos meses. Cuando registres el primero, lo vas a ver acá.
            </p>
          ) : (
            <ol className="grid h-56 grid-cols-6 items-end gap-2 md:gap-4">
              {months.map((m, i) => (
                <li key={m.from} className="flex h-full flex-col items-center justify-end gap-2">
                  <span
                    aria-hidden
                    // bg-input llega a 3:1 contra la tarjeta; el mes actual es negro en claro y lima sobre negro en oscuro.
                    className={`w-full max-w-12 rounded-t-lg rounded-b-sm ${i === 5 ? 'bg-foreground dark:bg-brand' : 'bg-input'}`}
                    style={{ height: barHeight(amounts[i]!) }}
                  />
                  <span className={`text-xs ${i === 5 ? 'font-bold text-foreground' : 'text-muted-foreground'}`}>
                    {m.label}
                  </span>
                  <span className="sr-only">: {formatMoney(series[i]!)}</span>
                </li>
              ))}
            </ol>
          )}
          <Link
            href={`${base}/reportes`}
            className={`flex min-h-12 items-center justify-between gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accent-foreground hover:underline ${focusRing}`}
          >
            Ver reportes
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        </Card>

        <div className="grid gap-6">
          <Card aria-labelledby="home-debtors">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 id="home-debtors" className="flex items-center gap-2 text-base font-bold">
                <TriangleAlert aria-hidden className="size-5 text-muted-foreground" />
                Morosos
                {debtors && debtors.members > 0 && (
                  <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive">
                    {debtors.members}
                  </span>
                )}
              </h2>
              <Link
                href={`${base}/morosos`}
                className={`text-sm font-bold underline underline-offset-4 max-md:-my-3 max-md:inline-flex max-md:min-h-11 max-md:items-center ${focusRing}`}
              >
                Ver todos
              </Link>
            </div>
            {!debtors ? (
              <p role="alert" className="text-sm text-destructive">
                No pudimos traer la lista. Probá de nuevo.
              </p>
            ) : debtors.items.length === 0 ? (
              <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <CheckCircle2 aria-hidden className="size-4 text-success" />
                No hay cuotas vencidas.
              </p>
            ) : (
              <ul>
                {debtors.items.map((debtor) => (
                  <li
                    key={debtor.gym_member_id}
                    className="relative flex items-center gap-3 border-b py-3 last:border-b-0 max-md:-mx-5 max-md:bg-destructive/5 max-md:px-5"
                  >
                    <span
                      aria-hidden
                      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold"
                    >
                      {initials(debtor.display_name)}
                    </span>
                    <div className="grid min-w-0 flex-1">
                      <Link
                        href={`${base}/socios/${debtor.gym_member_id}`}
                        className={`truncate text-sm font-bold hover:underline max-md:after:absolute max-md:after:inset-0 ${focusRing}`}
                      >
                        {debtor.display_name}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        Desde el {formatDate(debtor.oldest_due_date)} ({debtor.days_overdue}{' '}
                        {debtor.days_overdue === 1 ? 'día' : 'días'})
                      </span>
                    </div>
                    {/* Sin semáforo: list_debtors no trae el estado de acceso (con días de gracia puede seguir en amarillo). */}
                    <span className="whitespace-nowrap text-sm font-bold tabular-nums text-destructive">
                      <span className="sr-only">Debe </span>
                      {formatMoney(debtor.overdue_total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <StepsCard slug={slug} steps={steps} hasActivity={hasActivity} className="max-md:hidden" />
        </div>
      </div>
    </div>
  );
}
