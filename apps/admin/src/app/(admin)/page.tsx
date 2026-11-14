import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMoney } from '@gymbros/core';
import { ActionLink, Notice, PageHeader, Panel, StatTile } from '@/components/admin-ui';
import { AlertIcon, OkIcon } from '@/components/status-icons';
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
  gyms_trialing: number;
  gyms_in_courtesy: number;
  gyms_read_only_over_limit: number;
};

const STATUS: { key: string; label: string; one: string }[] = [
  { key: 'active', label: 'Activos', one: 'activo' },
  { key: 'suspended', label: 'Suspendidos', one: 'suspendido' },
  { key: 'closed', label: 'Cerrados', one: 'cerrado' },
];

export default async function AdminHome() {
  const { supabase } = await requirePlatformStaff();
  const [{ data, error }, planRows] = await Promise.all([
    supabase.rpc('admin_overview'),
    // El resumen agrupa por código ("estandar"); el nombre con tilde sale del catálogo.
    supabase.from('saas_plans').select('code, name'),
  ]);
  const planName = new Map((planRows.data ?? []).map((plan) => [plan.code, plan.name]));
  const overview = data as unknown as Overview | null;

  if (error || !overview) {
    return (
      <div className="grid gap-6">
        <PageHeader eyebrow="Negocio" title="Inicio" />
        <Notice tone="danger">
          No pudimos traer los números.{' '}
          <Link href="/" className="font-semibold underline underline-offset-4">
            Probá de nuevo
          </Link>
          .
        </Notice>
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
    { label: 'Gimnasios en solo lectura por límite', value: overview.gyms_read_only_over_limit, href: '/gimnasios' },
    { label: 'Gimnasios sin check-ins en 7 días', value: overview.gyms_without_checkins_7d, href: '/gimnasios' },
    { label: 'Accesos de emergencia abiertos', value: overview.active_access_grants, href: '/emergencia' },
    { label: 'Tareas con error (últimas 24 h)', value: overview.jobs_with_error_24h, href: '/operacion' },
    { label: 'Avisos que no salieron', value: overview.failed_deliveries, href: '/operacion' },
  ];
  const pending = checks.filter((c) => c.value > 0).length;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Inicio"
        description={
          <>
            El negocio de GymBrOS de un vistazo. <span className="text-highlight">Sin datos de socios</span>.
          </>
        }
      />

      {/* En el celular "Para revisar" sube arriba de los números (el encabezado queda primero). */}
      <div className="order-last grid gap-4 lg:order-none lg:grid-cols-3">
        {/* Bloque negro con el número que importa, como los bloques oscuros de la landing */}
        <StatTile
          tone="hero"
          label="Ingreso mensual (MRR)"
          value={formatMoney(overview.mrr)}
          hint="Lo que GymBrOS cobra por mes en planes activos. Los gimnasios en cortesía no suman."
        >
          <ActionLink href="/facturacion" variant="dark">
            Ver facturación
          </ActionLink>
        </StatTile>

        <Panel title="Gimnasios">
          <p className="text-5xl font-black tracking-tight">{totalGyms}</p>
          {totalGyms === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no hay gimnasios. Aparecen acá cuando se da de alta el primero.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {STATUS.map((s) => (
                <li key={s.key} className="rounded-full bg-secondary px-3 py-1 text-sm">
                  <span className="font-bold">{overview.gyms_by_status[s.key] ?? 0}</span>{' '}
                  {(overview.gyms_by_status[s.key] ?? 0) === 1 ? s.one : s.label.toLowerCase()}
                </li>
              ))}
              <li className="rounded-full bg-secondary px-3 py-1 text-sm">
                <span className="font-bold">{overview.gyms_trialing}</span> en prueba
              </li>
              <li className="rounded-full bg-secondary px-3 py-1 text-sm">
                <span className="font-bold">{overview.gyms_in_courtesy ?? 0}</span> en cortesía
              </li>
            </ul>
          )}
          <Link href="/gimnasios" className="w-fit text-sm font-semibold underline-offset-4 hover:underline">
            Ver todos
          </Link>
        </Panel>

        <Panel title="Gimnasios por plan">
          {plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Sin suscripciones todavía. Cuando un gimnasio elija un plan, lo ves acá.
            </p>
          ) : (
            <ul className="grid gap-3">
              {plans.map(([plan, count]) => (
                <li key={plan} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{planName.get(plan) ?? plan}</span>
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
              {pending === 0
                ? 'Nada pendiente: todo en orden.'
                : `${pending} ${pending === 1 ? 'cosa necesita' : 'cosas necesitan'} una mirada.`}
            </p>
          </div>
          <ActionLink href="/estado">Ver estado del sistema</ActionLink>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {checks.map((check) => {
            const ok = check.value === 0;
            return (
              <li key={check.label}>
                <Link
                  href={check.href}
                  className={`flex h-full items-center gap-4 rounded-2xl border p-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    ok ? 'bg-card' : 'border-warning/60 bg-card'
                  }`}
                >
                  <span className="min-w-12 text-3xl font-black tabular-nums">{check.value}</span>
                  <span className="grid min-w-0 gap-1">
                    <span className="text-sm font-medium leading-snug">{check.label}</span>
                    <span
                      className={`flex items-center gap-1 text-xs font-semibold ${ok ? 'text-success' : 'text-warning'}`}
                    >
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
