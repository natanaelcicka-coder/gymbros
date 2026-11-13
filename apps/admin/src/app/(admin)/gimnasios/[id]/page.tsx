import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime, formatMoney } from '@gymbros/core';
import { Card, CardContent, CardHeader, CardTitle } from '@gymbros/ui';
import { requirePlatformStaff } from '@/server/guard';
import { OpenGrant } from '../../emergencia/emergency-forms';
import { IssueInvoice } from '../../facturacion/billing-forms';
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
  timezone: string;
  created_at: string;
  city: string | null;
  currency: string;
  listed: boolean;
  join_from_search: boolean;
  has_logo: boolean;
  member_records_active: number;
  member_records_archived: number;
  members_linked: number;
  members_new_30d: number;
  checkins_7d: number;
  checkins_30d: number;
  last_checkin_at: string | null;
  join_requests_pending: number;
  active_plans: number;
  staff_by_role: { owner: number; reception: number; trainer: number };
  last_activity_at: string | null;
  invoices: { id: string; period_start: string; amount: string; status: string; due_date: string }[];
};

function InfoCard({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

const yesNo = (value: boolean) => (value ? 'Sí' : 'No');
const when = (value: string | null) => (value ? formatDateTime(value) : 'Nunca');

export default async function GymDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, platformRole } = await requirePlatformStaff();
  const canBill = platformRole === 'superadmin' || platformRole === 'finance';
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

      {/* Solo conteos y datos del gimnasio: nunca montos ni datos personales de los socios. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <InfoCard
          title="Suscripción a GymBrOS"
          rows={[
            ['Plan', `${gym.plan_name} (${gym.subscription_status})`],
            [
              'Precio mensual',
              `${formatMoney(gym.price_override ?? gym.monthly_price)}${gym.price_override ? ' (precio especial)' : ''}`,
            ],
            ['Prueba hasta', gym.trial_ends_on ? formatDate(gym.trial_ends_on) : '—'],
            ['Período hasta', gym.current_period_end ? formatDate(gym.current_period_end) : '—'],
            ['Alta en GymBrOS', formatDateTime(gym.created_at)],
          ]}
        />
        <InfoCard
          title="Socios"
          rows={[
            [
              'Activos con plan',
              `${gym.active_members}${gym.max_active_members ? ` de ${gym.max_active_members}` : ' (sin límite)'}`,
            ],
            ['Fichas activas', gym.member_records_active],
            ['Fichas archivadas', gym.member_records_archived],
            ['Con la app vinculada', gym.members_linked],
            ['Altas en 30 días', gym.members_new_30d],
            ['Pedidos de ingreso pendientes', gym.join_requests_pending],
          ]}
        />
        <InfoCard
          title="Actividad"
          rows={[
            ['Check-ins en 7 días', gym.checkins_7d],
            ['Check-ins en 30 días', gym.checkins_30d],
            ['Último check-in', when(gym.last_checkin_at)],
            ['Última acción del equipo', when(gym.last_activity_at)],
          ]}
        />
        <InfoCard
          title="Equipo y estructura"
          rows={[
            ['Equipo activo', gym.staff_count],
            ['Dueños', gym.staff_by_role.owner],
            ['Recepción', gym.staff_by_role.reception],
            ['Entrenadores', gym.staff_by_role.trainer],
            ['Sucursales', gym.branch_count],
            ['Planes que ofrece', gym.active_plans],
          ]}
        />
        <InfoCard
          title="Perfil público"
          rows={[
            ['Usuario', `@${gym.slug}`],
            ['Ciudad', gym.city ?? '—'],
            ['Aparece en el buscador', yesNo(gym.listed)],
            ['Acepta pedidos desde el buscador', yesNo(gym.join_from_search)],
            ['Logo cargado', yesNo(gym.has_logo)],
            ['Moneda', gym.currency],
            ['Zona horaria', gym.timezone],
          ]}
        />
      </div>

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
        {canBill && <IssueInvoice gymId={id} />}
        {gym.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay facturas.</p>
        ) : (
          <table className="block w-full overflow-x-auto text-sm sm:table">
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

      {platformRole === 'superadmin' && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">Acceso de emergencia</h2>
          <p className="text-sm text-muted-foreground">
            Abre datos de contacto por tiempo limitado (máximo 60 minutos). Queda auditado y el gimnasio recibe un
            aviso. Los accesos vigentes están en{' '}
            <Link className="underline" href="/emergencia">
              Emergencia
            </Link>
            .
          </p>
          <OpenGrant gymId={id} />
        </section>
      )}
    </div>
  );
}
