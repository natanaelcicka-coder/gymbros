import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMoney } from '@gymbros/core';
import { requirePlatformStaff } from '@/server/guard';

export const metadata: Metadata = { title: 'Inicio' };

type Overview = {
  mrr: string;
  gyms_by_status: Record<string, number>;
  gyms_by_plan: Record<string, number>;
  saas_invoices_overdue: number;
  gyms_at_limit: number;
  gyms_without_checkins_7d: number;
  active_access_grants: number;
  jobs_with_error_24h: number;
  failed_deliveries: number;
};

const STATUS: { key: string; label: string }[] = [
  { key: 'active', label: 'Activos' },
  { key: 'suspended', label: 'Suspendidos' },
  { key: 'closed', label: 'Cerrados' },
];

// Íconos dibujados acá: la Admin no tiene lucide-react entre sus dependencias.
function OkIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className="size-5">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </svg>
  );
}
function AlertIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className="size-5">
      <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

function Panel({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`grid content-start gap-4 rounded-3xl border bg-card p-5 ${className}`}>
      <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

export default async function AdminHome() {
  const { supabase } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_overview');
  const overview = data as unknown as Overview | null;

  if (error || !overview) {
    return (
      <div className="grid gap-3">
        <h1 className="text-3xl font-black uppercase tracking-tight">Inicio</h1>
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          No pudimos traer los números. <Link href="/" className="font-semibold underline underline-offset-4">Probá de nuevo</Link>.
        </p>
      </div>
    );
  }

  const totalGyms = Object.values(overview.gyms_by_status).reduce((sum, n) => sum + n, 0);
  const plans = Object.entries(overview.gyms_by_plan).sort(([, a], [, b]) => b - a);
  const maxPlan = Math.max(1, ...plans.map(([, n]) => n));

  // Lo que puede necesitar una mano: en cero, "Todo bien"; si no, "Revisar" (siempre ícono + texto).
  const checks = [
    { label: 'Facturas vencidas', value: overview.saas_invoices_overdue, href: '/facturacion?vencidas=1' },
    { label: 'Gimnasios al 90% del límite de socios', value: overview.gyms_at_limit, href: '/gimnasios' },
    { label: 'Gimnasios sin check-ins en 7 días', value: overview.gyms_without_checkins_7d, href: '/gimnasios' },
    { label: 'Accesos de emergencia abiertos', value: overview.active_access_grants, href: '/emergencia' },
    { label: 'Tareas con error (últimas 24 h)', value: overview.jobs_with_error_24h, href: '/operacion' },
    { label: 'Avisos que no salieron', value: overview.failed_deliveries, href: '/operacion' },
  ];
  const pending = checks.filter((c) => c.value > 0).length;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-3xl font-black uppercase tracking-tight">Inicio</h1>
        <p className="text-sm text-muted-foreground">
          El negocio de GymBrOS de un vistazo. <span className="text-highlight">Sin datos de socios</span>.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Bloque negro con el número que importa, como los bloques oscuros de la landing */}
        <section className="relative isolate grid content-between gap-6 overflow-hidden rounded-3xl bg-[#0b0b0b] p-6 text-white">
          <div aria-hidden className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-brand/15 blur-3xl" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-white/50">Ingreso mensual (MRR)</h2>
          <div className="grid gap-1">
            <p className="break-words text-4xl font-black tracking-tight text-brand sm:text-5xl">{formatMoney(overview.mrr)}</p>
            <p className="text-sm text-white/60">Lo que GymBrOS cobra por mes en planes activos.</p>
          </div>
          <Link
            href="/facturacion"
            className="w-fit rounded-full bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Ver facturación
          </Link>
        </section>

        <Panel title="Gimnasios">
          <p className="text-5xl font-black tracking-tight">{totalGyms}</p>
          {totalGyms === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay gimnasios. Aparecen acá cuando se da de alta el primero.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {STATUS.map((s) => (
                <li key={s.key} className="rounded-full bg-secondary px-3 py-1 text-sm">
                  <span className="font-bold">{overview.gyms_by_status[s.key] ?? 0}</span> {s.label.toLowerCase()}
                </li>
              ))}
            </ul>
          )}
          <Link href="/gimnasios" className="w-fit text-sm font-semibold underline-offset-4 hover:underline">
            Ver todos
          </Link>
        </Panel>

        <Panel title="Gimnasios por plan">
          {plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin suscripciones todavía. Cuando un gimnasio elija un plan, lo ves acá.</p>
          ) : (
            <ul className="grid gap-3">
              {plans.map(([plan, count]) => (
                <li key={plan} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium" title={plan}>
                      {plan}
                    </span>
                    <span className="font-bold">{count}</span>
                  </div>
                  <div aria-hidden className="h-2 rounded-full bg-secondary">
                    <div className="h-2 rounded-full bg-brand" style={{ width: `${(count / maxPlan) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link href="/planes" className="w-fit text-sm font-semibold underline-offset-4 hover:underline">
            Ver planes
          </Link>
        </Panel>
      </div>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="grid gap-0.5">
            <h2 className="text-xl font-black uppercase tracking-tight">Para revisar</h2>
            <p className="text-sm text-muted-foreground">
              {pending === 0 ? 'Nada pendiente: todo en orden.' : `${pending} ${pending === 1 ? 'cosa necesita' : 'cosas necesitan'} una mirada.`}
            </p>
          </div>
          <Link
            href="/estado"
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Ver estado del sistema
          </Link>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {checks.map((check) => {
            const ok = check.value === 0;
            return (
              <li key={check.label}>
                <Link
                  href={check.href}
                  className={`flex h-full items-center gap-4 rounded-2xl border p-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    ok ? 'bg-card' : 'border-warning/50 bg-warning/5'
                  }`}
                >
                  <span className="min-w-12 text-3xl font-black tabular-nums">{check.value}</span>
                  <span className="grid min-w-0 gap-1">
                    <span className="text-sm font-medium leading-snug">{check.label}</span>
                    <span className={`flex items-center gap-1 text-xs font-semibold ${ok ? 'text-success' : 'text-warning'}`}>
                      {ok ? <OkIcon /> : <AlertIcon />}
                      {ok ? 'Todo bien' : 'Revisar'}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
