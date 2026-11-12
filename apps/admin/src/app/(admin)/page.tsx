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

const STATUS: Record<string, string> = { active: 'activos', suspended: 'suspendidos', closed: 'cerrados' };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 rounded-lg border p-3">
      <span className="text-xs uppercase tracking-wide text-muted-foreground">{title}</span>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export default async function AdminHome() {
  const { supabase } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_overview');
  const overview = data as unknown as Overview | null;

  if (error || !overview) {
    return (
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold">Inicio</h1>
        <p className="text-sm text-destructive">No pudimos traer los números. Probá de nuevo.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Inicio</h1>
        <p className="text-sm text-muted-foreground">
          El negocio de GymBrOS de un vistazo. <span className="text-highlight">Sin datos de socios</span>.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="MRR">
          <span className="text-2xl font-semibold">{formatMoney(overview.mrr)}</span>
        </Card>
        <Card title="Gimnasios">
          {Object.entries(overview.gyms_by_status)
            .map(([status, count]) => `${count} ${STATUS[status] ?? status}`)
            .join(' · ') || 'sin gimnasios'}
        </Card>
        <Card title="Por plan">
          {Object.entries(overview.gyms_by_plan)
            .map(([plan, count]) => `${plan}: ${count}`)
            .join(' · ') || 'sin suscripciones'}
        </Card>
        <Card title="Facturas vencidas">
          <Link className="underline" href="/facturacion?vencidas=1">
            {overview.saas_invoices_overdue}
          </Link>
        </Card>
        <Card title="Gimnasios ≥ 90% del límite">{overview.gyms_at_limit}</Card>
        <Card title="Sin check-ins en 7 días">{overview.gyms_without_checkins_7d}</Card>
        <Card title="Accesos de emergencia activos">{overview.active_access_grants}</Card>
        <Card title="Estado del sistema">
          <Link className="underline" href="/estado">
            Ver si todo funciona
          </Link>
        </Card>
        <Card title="Tareas con error (24 h)">
          <Link className="underline" href="/operacion">
            {overview.jobs_with_error_24h}
          </Link>
        </Card>
        <Card title="Avisos fallidos">
          <Link className="underline" href="/operacion">
            {overview.failed_deliveries}
          </Link>
        </Card>
      </div>
    </div>
  );
}
