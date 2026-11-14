import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime, formatMoney, gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { BackLink, Notice, PageHeader, Panel, StatTile, StatusPill, TableCard, type Tone } from '@/components/admin-ui';
import { ReceiptIcon, ShieldIcon, TagIcon } from '@/components/status-icons';
import { addDays, PROMO_KIND_LABEL, SUBSCRIPTION_LABEL } from '@/lib/saas';
import { requirePlatformStaff } from '@/server/guard';
import { OpenGrant } from '../../emergencia/emergency-forms';
import { IssueInvoice } from '../../facturacion/billing-forms';
import { GymStatusPill, MembersMeter, PlanChip, SubscriptionPill } from '../gym-pills';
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
  discount_percent: number | null;
  discount_until: string | null;
  over_limit_since: string | null;
  early_access: boolean;
  // Última cortesía (puede estar vencida); courtesy_active dice si sigue vigente hoy.
  courtesy_from: string | null;
  courtesy_until: string | null;
  courtesy_active: boolean;
  effective_plan_name: string;
  effective_max_active_members: number | null;
  write_block: 'suspended' | 'over_limit' | null;
  promos: { code: string; kind: string; redeemed_at: string }[];
  invoices: { id: string; period_start: string; amount: string; status: string; due_date: string }[];
};

function InfoCard({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <Panel title={title}>
      <dl className="grid text-sm">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-4 border-b py-2.5 first:pt-0 last:border-0 last:pb-0"
          >
            <dt className="text-muted-foreground">{label}</dt>
            {/* anywhere: la zona horaria o el @usuario no tienen espacios y si no rompen la tarjeta. */}
            <dd className="min-w-0 text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const INVOICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: 'Abierta', tone: 'neutral' },
  partial: { label: 'Parcial', tone: 'warning' },
  paid: { label: 'Pagada', tone: 'success' },
  void: { label: 'Anulada', tone: 'neutral' },
};

// Los formularios compartidos traen su propio borde; adentro de una tarjeta sobra.
const bareForm = '[&>form]:border-0 [&>form]:p-0';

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

  // Con cortesía vigente, el límite y el nombre que valen son los del plan regalado; la plata sigue siendo del plan propio.
  const courtesy = gym.courtesy_active === true;
  const courtesyUntil = gym.courtesy_until ? formatDate(gym.courtesy_until) : '';
  const limit = courtesy ? gym.effective_max_active_members : gym.max_active_members;
  const planName = courtesy ? gym.effective_plan_name : gym.plan_name;
  const overLimit = limit !== null && gym.active_members > limit;
  const readOnlyOn = gym.over_limit_since ? formatDate(addDays(gym.over_limit_since, 7)) : '';
  const notice =
    gym.write_block === 'suspended'
      ? 'Sin escritura: el gimnasio está suspendido o su suscripción no está vigente.'
      : gym.write_block === 'over_limit'
        ? `Solo lectura por límite desde el ${readOnlyOn}: tiene ${gym.active_members} socios activos y el plan ${planName} permite ${limit}.`
        : gym.over_limit_since && overLimit
          ? `Pasado del límite: tiene ${gym.active_members} socios activos y el plan ${planName} permite ${limit}. Si no baja o cambia de plan, queda en solo lectura el ${readOnlyOn}.`
          : null;
  const afterCourtesy =
    courtesy && gym.max_active_members !== null && gym.active_members > gym.max_active_members
      ? `Cuando termine la cortesía queda pasado del límite: tiene ${gym.active_members} socios activos y su plan ${gym.plan_name} permite ${gym.max_active_members}.`
      : null;
  const courtesyRow = courtesy
    ? `Plan ${planName} hasta el ${courtesyUntil} (desde el ${formatDate(gym.courtesy_from ?? '')})`
    : courtesyUntil
      ? `Terminó el ${courtesyUntil}`
      : '—';
  const today = gymToday();
  const discount =
    gym.discount_percent && gym.discount_until
      ? `${gym.discount_percent} % hasta el ${formatDate(gym.discount_until)}${gym.discount_until < today ? ' (terminado)' : ''}`
      : 'Sin descuento';
  const price = formatMoney(gym.price_override ?? gym.monthly_price);
  const specialPrice = gym.price_override !== null;

  return (
    <div className="grid gap-6">
      <BackLink href="/gimnasios">Gimnasios</BackLink>
      <PageHeader
        eyebrow="Negocio"
        title={gym.name}
        description={`@${gym.slug}${gym.city ? ` · ${gym.city}` : ''}`}
        actions={
          <>
            <GymStatusPill status={gym.status} />
            <PlanChip>{gym.plan_name}</PlanChip>
            <SubscriptionPill status={gym.subscription_status} />
          </>
        }
      />

      {notice && (
        <div role="status">
          <Notice tone="warning">{notice}</Notice>
        </div>
      )}
      {afterCourtesy && (
        <div role="status">
          <Notice tone="warning">{afterCourtesy}</Notice>
        </div>
      )}

      {/* Solo conteos y datos del gimnasio: nunca montos ni datos personales de los socios. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          tone="hero"
          label="Socios activos"
          value={gym.active_members}
          hint={limit ? `de ${limit} que permite el plan ${planName}` : 'Su plan no tiene límite de socios'}
        >
          <MembersMeter active={gym.active_members} limit={limit} dark />
        </StatTile>
        <StatTile
          label="Precio mensual"
          value={price}
          hint={
            courtesy
              ? `Sin cargo hasta el ${courtesyUntil} por la cortesía`
              : specialPrice
                ? 'Precio especial para este gimnasio'
                : `Precio del plan ${gym.plan_name}`
          }
        />
        <StatTile
          label="Check-ins en 7 días"
          value={gym.checkins_7d}
          hint={`${gym.checkins_30d} en los últimos 30 días`}
        />
        <StatTile label="Equipo activo" value={gym.staff_count} hint={`Sucursales: ${gym.branch_count}`} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <InfoCard
          title="Suscripción a GymBrOS"
          rows={[
            ['Plan', `${gym.plan_name} (${SUBSCRIPTION_LABEL[gym.subscription_status] ?? gym.subscription_status})`],
            [
              'Precio mensual',
              `${price}${courtesy ? ` (sin cargo hasta el ${courtesyUntil})` : specialPrice ? ' (precio especial)' : ''}`,
            ],
            ['Descuento', discount],
            ['Cortesía', courtesyRow],
            ['Prueba hasta', gym.trial_ends_on ? formatDate(gym.trial_ends_on) : '—'],
            ['Período hasta', gym.current_period_end ? formatDate(gym.current_period_end) : '—'],
            ['Alta en GymBrOS', formatDateTime(gym.created_at)],
          ]}
        />
        <InfoCard
          title="Socios"
          rows={[
            ['Activos con plan', `${gym.active_members}${limit ? ` de ${limit}` : ' (sin límite)'}`],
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
        <Panel title="Promociones">
          {gym.promos.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <TagIcon className="size-4" />
              No usó ningún código de promoción.
            </p>
          ) : (
            <ul className="grid gap-2">
              {gym.promos.map((promo) => (
                <li
                  key={`${promo.code}-${promo.redeemed_at}`}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-accent px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2 font-bold">
                    <TagIcon className="size-4" />
                    {promo.code}
                  </span>
                  <span>
                    {PROMO_KIND_LABEL[promo.kind] ?? promo.kind} · {formatDateTime(promo.redeemed_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm">
            <span className="text-muted-foreground">Descuento: </span>
            <span className="font-semibold">{discount}</span>
          </p>
        </Panel>
        <InfoCard
          title="Perfil público"
          rows={[
            ['Usuario', `@${gym.slug}`],
            ['Ciudad', gym.city ?? '—'],
            ['Aparece en el buscador', yesNo(gym.listed)],
            ['Acepta pedidos desde el buscador', yesNo(gym.join_from_search)],
            ['Logo cargado', yesNo(gym.has_logo)],
            ['Moneda', gym.currency],
            // Espacio de ancho cero después de cada barra: corta en "America/ Argentina/ …" y no a mitad de palabra.
            ['Zona horaria', gym.timezone.replaceAll('/', '/\u200b')],
          ]}
        />
      </div>

      {/* Solo lectura no puede ninguna acción; los demás roles ven las suyas (GymActions). */}
      {platformRole !== 'readonly' && (
        <Panel
          title="Acciones"
          description="Cada acción queda auditada y pide el código de tu app: son cambios sobre el servicio que le cobramos al gimnasio. La cortesía no pide motivo."
        >
          <GymActions
            gymId={id}
            role={platformRole}
            plans={plans}
            planCode={gym.plan_code}
            status={gym.status}
            trialing={gym.subscription_status === 'trialing'}
            earlyAccess={gym.early_access}
            courtesyUntil={courtesy ? gym.courtesy_until : null}
            today={today}
          />
        </Panel>
      )}

      {gym.invoices.length === 0 ? (
        <Panel title="Facturas SaaS" className={bareForm}>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <ReceiptIcon className="size-4" />
            Todavía no hay facturas.
          </p>
          {canBill && <IssueInvoice gymId={id} />}
        </Panel>
      ) : (
        <>
          <TableCard title="Facturas SaaS">
            <TableHeader>
              <TableRow>
                <TableHead>Período</TableHead>
                <TableHead>Vence</TableHead>
                <TableHead className="text-right">Monto</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {gym.invoices.map((invoice) => {
                const s = INVOICE_STATUS[invoice.status] ?? { label: invoice.status, tone: 'neutral' as const };
                const overdue = (invoice.status === 'open' || invoice.status === 'partial') && invoice.due_date < today;
                return (
                  <TableRow key={invoice.id}>
                    <TableCell>{formatDate(invoice.period_start)}</TableCell>
                    <TableCell>{formatDate(invoice.due_date)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatMoney(invoice.amount)}
                    </TableCell>
                    <TableCell>
                      <StatusPill tone={overdue ? 'danger' : s.tone}>
                        {s.label}
                        {overdue ? ' · vencida' : ''}
                      </StatusPill>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </TableCard>
          {canBill && (
            <Panel title="Emitir factura" className={bareForm}>
              <IssueInvoice gymId={id} />
            </Panel>
          )}
        </>
      )}

      {platformRole === 'superadmin' && (
        <Panel
          className={`border-destructive/50 bg-destructive/5 ${bareForm}`}
          title={
            <span className="flex items-center gap-2">
              <ShieldIcon className="size-4 text-destructive" />
              Acceso de emergencia
            </span>
          }
          description={
            <>
              Abre datos de contacto por tiempo limitado (máximo 60 minutos). Queda auditado y el gimnasio recibe un
              aviso. Los accesos vigentes están en{' '}
              <Link className="font-semibold text-foreground underline underline-offset-4" href="/emergencia">
                Emergencia
              </Link>
              .
            </>
          }
        >
          <OpenGrant gymId={id} />
        </Panel>
      )}
    </div>
  );
}
