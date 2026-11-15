import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime, formatMoney, gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@gymbros/ui';
import { BackLink, Notice, Panel, StatTile, StatusPill, TableCard, type Tone } from '@/components/admin-ui';
import {
  ActivityIcon,
  ClockIcon,
  OkIcon,
  PauseIcon,
  ReceiptIcon,
  ShieldIcon,
  UserIcon,
  UsersIcon,
} from '@/components/status-icons';
import { TrendChart } from '@/components/trend-chart';
import { type Growth, lastAndBefore, signed, weekCounts } from '@/lib/growth';
import { addDays, PROMO_KIND_LABEL, SUBSCRIPTION_LABEL } from '@/lib/saas';
import { requirePlatformStaff } from '@/server/guard';
import { OpenGrant } from '../../emergencia/emergency-forms';
import { IssueInvoice } from '../../facturacion/billing-forms';
import { ChainLink, GymStatusPill, MembersMeter, PlanChip, SubscriptionPill } from '../gym-pills';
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
  chain: { chain_id: string; name: string; gym_count: number } | null;
  invoices: { id: string; period_start: string; amount: string; status: string; due_date: string }[];
};

/** Filas etiqueta/valor. Los e2e leen "dt + dd": no cambiar la estructura. */
function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid text-sm">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-4 border-b border-dashed py-2.5 first:pt-0 last:border-0 last:pb-0"
        >
          <dt className="text-muted-foreground">{label}</dt>
          {/* anywhere: la zona horaria o el @usuario no tienen espacios y si no rompen la tarjeta. */}
          <dd className="min-w-0 text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Número chico en una cajita gris: para desglosar (roles del equipo). */
function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="grid gap-0.5 rounded-2xl bg-muted px-3 py-2.5">
      <span className="text-2xl font-black tabular-nums">{value}</span>
      <span className="hyphens-auto text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

/** Sí/no como lista de chequeo: ícono + texto, nunca solo color. */
function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? OkIcon : PauseIcon;
  return (
    <li className="flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-sm">
      <span className="min-w-0">{children}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold">
        <Icon className={cn('size-4', ok ? 'text-success' : 'text-muted-foreground')} />
        {ok ? 'Sí' : 'No'}
      </span>
    </li>
  );
}

/** Dato rápido de la tarjeta de identidad. */
function QuickFact({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted [&_svg]:size-4">
        {icon}
      </span>
      <div className="grid min-w-0">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-sm font-semibold">{value}</span>
      </div>
    </div>
  );
}

type StaffPerson = {
  user_id: string;
  role: 'owner' | 'reception' | 'trainer';
  display_name: string | null;
  email: string | null;
  email_confirmed: boolean;
  joined_at: string;
  last_sign_in_at: string | null;
  has_mfa: boolean;
  phone_hint: string | null;
  phone_verified: boolean;
};

const ROLE: Record<StaffPerson['role'], { label: string; tone: Tone }> = {
  owner: { label: 'Dueño', tone: 'success' },
  reception: { label: 'Recepción', tone: 'neutral' },
  trainer: { label: 'Entrenador', tone: 'neutral' },
};

/** Una persona del equipo: quién es y cómo contactarla. Solo datos de su cuenta, nunca de los socios. */
function PersonCard({ person }: { person: StaffPerson }) {
  const name = person.display_name?.trim() || 'Sin nombre';
  const role = ROLE[person.role];
  return (
    <li className="grid gap-3 rounded-2xl border p-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-full text-sm font-black',
            person.role === 'owner' ? 'bg-brand text-brand-foreground' : 'bg-muted',
          )}
        >
          {initials(name) || '?'}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-words font-bold">{name}</p>
            <StatusPill tone={role.tone}>{role.label}</StatusPill>
          </div>
          {person.email ? (
            <a
              href={`mailto:${person.email}`}
              className="w-fit text-sm font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {person.email}
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">Sin email</p>
          )}
        </div>
      </div>
      <Facts
        rows={[
          ['Email confirmado', person.email_confirmed ? 'Sí' : 'No'],
          [
            'Teléfono',
            person.phone_hint
              ? `•••• ${person.phone_hint} · ${person.phone_verified ? 'verificado' : 'sin verificar'}`
              : 'Sin cargar',
          ],
          ['Segundo factor', person.has_mfa ? 'Activo' : 'Sin activar'],
          ['Último ingreso', when(person.last_sign_in_at)],
          ['En el equipo desde', formatDate(gymToday(new Date(person.joined_at)))],
        ]}
      />
    </li>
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

const when = (value: string | null) => (value ? formatDateTime(value) : 'Nunca');
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('');

export default async function GymDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, platformRole } = await requirePlatformStaff();
  const canBill = platformRole === 'superadmin' || platformRole === 'finance';
  // Solo lectura no tiene acciones ni emergencia: sin costado, la ficha usa todo el ancho.
  const hasSide = platformRole !== 'readonly';
  const [{ data, error }, planRows, growthResult, staffResult] = await Promise.all([
    supabase.rpc('admin_gym_detail', { p_gym_id: id }),
    supabase.from('saas_plans').select('code, name').order('sort_order'),
    supabase.rpc('admin_growth', { p_gym_id: id }),
    supabase.rpc('admin_gym_staff', { p_gym_id: id }),
  ]);
  if (error || !data) notFound();
  const gym = data as unknown as Detail;
  // Si el equipo no se puede traer, la ficha igual se muestra y lo avisa.
  const staff = staffResult.error ? null : ((staffResult.data as unknown as StaffPerson[] | null) ?? []);
  const owners = (staff ?? []).filter((person) => person.role === 'owner');
  const ownerFact =
    staff === null
      ? 'No se pudo cargar'
      : owners.length === 0
        ? 'Sin dueño activo'
        : owners.map((o) => o.display_name?.trim() || o.email || 'Sin nombre').join(', ');
  const plans = (planRows.data ?? []) as { code: string; name: string }[];
  // Si las métricas fallan, la ficha igual se muestra: el gráfico avisa.
  const growth = growthResult.error ? null : (growthResult.data as unknown as Growth | null);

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
  const promos =
    gym.promos.length === 0
      ? 'Ninguna'
      : gym.promos
          .map((p) => `${p.code} (${PROMO_KIND_LABEL[p.kind] ?? p.kind}, ${formatDateTime(p.redeemed_at)})`)
          .join(' · ');
  const linkedShare =
    gym.member_records_active > 0 ? Math.round((gym.members_linked / gym.member_records_active) * 100) : null;
  const weeks = growth?.weeks ?? [];
  const members = lastAndBefore(weeks.map((w) => w.active_members));

  return (
    <div className="grid gap-6">
      <BackLink href="/gimnasios">Gimnasios</BackLink>

      {/* Identidad: quién es, en qué estado está y cuándo se movió por última vez. */}
      <header className="grid gap-5 rounded-3xl border bg-card p-5 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden
            className="grid size-16 shrink-0 place-items-center rounded-2xl bg-brand text-2xl font-black text-brand-foreground"
          >
            {initials(gym.name)}
          </span>
          <div className="grid min-w-0 gap-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-highlight">Gimnasio</p>
            <h1 className="break-words text-3xl font-black uppercase leading-none tracking-tight">{gym.name}</h1>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              @{gym.slug}
              {gym.city ? ` · ${gym.city}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <GymStatusPill status={gym.status} />
              <PlanChip>{courtesy ? `${planName} · cortesía` : gym.plan_name}</PlanChip>
              <SubscriptionPill status={gym.subscription_status} />
              <ChainLink row={{ chain_id: gym.chain?.chain_id ?? null, chain_name: gym.chain?.name ?? null }} />
            </div>
          </div>
        </div>
        <div className="grid gap-4 border-t border-dashed pt-4 sm:grid-cols-2 xl:grid-cols-4">
          <QuickFact icon={<UserIcon />} label={owners.length > 1 ? 'Dueños' : 'Dueño'} value={ownerFact} />
          <QuickFact icon={<ClockIcon />} label="Alta en GymBrOS" value={formatDateTime(gym.created_at)} />
          <QuickFact icon={<ActivityIcon />} label="Último check-in" value={when(gym.last_checkin_at)} />
          <QuickFact icon={<UsersIcon />} label="Última acción del equipo" value={when(gym.last_activity_at)} />
        </div>
      </header>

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

      {/* El costado recién desde 2xl: antes, la columna principal queda tan angosta que los gráficos no se leen. */}
      <div className={cn('grid items-start gap-6', hasSide && '2xl:grid-cols-[minmax(0,1fr)_24rem]')}>
        <div className="grid min-w-0 gap-6">
          <Panel
            title="Dueños y equipo"
            description="Quiénes manejan el gimnasio y cómo contactarlos. Cada vez que se abre esta ficha queda registrado."
          >
            {staff === null ? (
              <Notice tone="danger">No pudimos traer el equipo. Probá de nuevo en un rato.</Notice>
            ) : staff.length === 0 ? (
              <p className="text-sm text-muted-foreground">Este gimnasio no tiene a nadie activo en el equipo.</p>
            ) : (
              <ul aria-label="Personas del equipo" className="grid gap-3 lg:grid-cols-2">
                {staff.map((person) => (
                  <PersonCard key={person.user_id} person={person} />
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Uso en las últimas 12 semanas"
            description="Una foto por semana. La semana en curso va más clara."
          >
            {!growth ? (
              <Notice tone="danger">
                No pudimos traer el uso del gimnasio. Recargá la página para probar de nuevo.
              </Notice>
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                <div className="grid content-start gap-3">
                  <div className="grid gap-0.5">
                    <h3 className="text-sm font-bold">Socios activos</h3>
                    <p className="text-xs text-muted-foreground">
                      {members.last !== null && members.before !== null
                        ? `${signed(members.last - members.before)} en las últimas 4 semanas`
                        : 'Se cuenta una vez por día'}
                    </p>
                  </div>
                  <TrendChart
                    kind="area"
                    caption="Socios activos por semana"
                    points={weekCounts(weeks, (w) => w.active_members)}
                    empty="Todavía no hay conteos de socios para este gimnasio."
                  />
                </div>
                <div className="grid content-start gap-3">
                  <div className="grid gap-0.5">
                    <h3 className="text-sm font-bold">Check-ins por semana</h3>
                    <p className="text-xs text-muted-foreground">
                      La semana pasada: {weeks.at(-2)?.checkins ?? 0}. Esta semana van {weeks.at(-1)?.checkins ?? 0}.
                    </p>
                  </div>
                  <TrendChart
                    caption="Check-ins por semana"
                    points={weekCounts(weeks, (w) => w.checkins)}
                    empty="Todavía no hay check-ins en las últimas 12 semanas."
                  />
                </div>
              </div>
            )}
          </Panel>

          <div className="grid gap-6 md:grid-cols-2">
            <Panel title="Suscripción a GymBrOS">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 rounded-2xl bg-accent px-4 py-3">
                <div className="grid">
                  <span className="text-xs text-muted-foreground">Plan</span>
                  <span className="text-xl font-black uppercase tracking-tight">{gym.plan_name}</span>
                </div>
                <div className="grid text-right">
                  <span className="text-xs text-muted-foreground">
                    {courtesy ? 'Sin cargo por la cortesía' : specialPrice ? 'Precio especial' : 'Por mes'}
                  </span>
                  <span className="text-xl font-black tabular-nums">{price}</span>
                </div>
              </div>
              <Facts
                rows={[
                  ['Estado', SUBSCRIPTION_LABEL[gym.subscription_status] ?? gym.subscription_status],
                  ['Descuento', discount],
                  ['Cortesía', courtesyRow],
                  ['Prueba hasta', gym.trial_ends_on ? formatDate(gym.trial_ends_on) : '—'],
                  ['Período hasta', gym.current_period_end ? formatDate(gym.current_period_end) : '—'],
                  ['Promociones', promos],
                ]}
              />
            </Panel>

            <Panel title="Socios">
              <div className="grid gap-2 rounded-2xl bg-muted px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold">Con la app vinculada</span>
                  <span className="text-xl font-black tabular-nums">
                    {linkedShare === null ? '—' : `${linkedShare} %`}
                  </span>
                </div>
                <div aria-hidden className="h-2 rounded-full bg-card">
                  <div className="h-2 rounded-full bg-primary" style={{ width: `${linkedShare ?? 0}%` }} />
                </div>
                <span className="text-xs text-muted-foreground">
                  {gym.members_linked} de {gym.member_records_active} fichas activas
                </span>
              </div>
              <Facts
                rows={[
                  ['Activos con plan', `${gym.active_members}${limit ? ` de ${limit}` : ' (sin límite)'}`],
                  ['Fichas activas', gym.member_records_active],
                  ['Fichas archivadas', gym.member_records_archived],
                  ['Altas en 30 días', gym.members_new_30d],
                  ['Pedidos de ingreso pendientes', gym.join_requests_pending],
                ]}
              />
            </Panel>

            <Panel title="Equipo y estructura">
              <div className="grid grid-cols-3 gap-2">
                <MiniStat label={gym.staff_by_role.owner === 1 ? 'Dueño' : 'Dueños'} value={gym.staff_by_role.owner} />
                <MiniStat label="Recepción" value={gym.staff_by_role.reception} />
                <MiniStat
                  label={gym.staff_by_role.trainer === 1 ? 'Entrenador' : 'Entrenadores'}
                  value={gym.staff_by_role.trainer}
                />
              </div>
              <Facts
                rows={[
                  ['Equipo activo', gym.staff_count],
                  ['Sucursales', gym.branch_count],
                  ['Planes que ofrece', gym.active_plans],
                ]}
              />
            </Panel>

            <Panel title="Perfil público">
              <ul className="grid gap-2">
                <Check ok={gym.listed}>Aparece en el buscador</Check>
                <Check ok={gym.join_from_search}>Acepta pedidos desde el buscador</Check>
                <Check ok={gym.has_logo}>Logo cargado</Check>
              </ul>
              <Facts
                rows={[
                  ['Usuario', `@${gym.slug}`],
                  ['Ciudad', gym.city ?? '—'],
                  ['Moneda', gym.currency],
                  // Espacio de ancho cero después de cada barra: corta en "America/ Argentina/ …" y no a mitad de palabra.
                  ['Zona horaria', gym.timezone.replaceAll('/', '/​')],
                ]}
              />
            </Panel>
          </div>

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
                    const overdue =
                      (invoice.status === 'open' || invoice.status === 'partial') && invoice.due_date < today;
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
        </div>

        {/* Costado en pantallas anchas: lo que se hace sobre el gimnasio, separado de lo que se mira. */}
        {hasSide && (
          <aside aria-label="Acciones sobre el gimnasio" className="grid min-w-0 gap-6">
            {/* Cada rol ve solo sus acciones (GymActions). */}
            <Panel
              title="Acciones"
              description="Cada una queda auditada y pide el código de tu app. La cortesía no pide motivo."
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
                    Abre datos de contacto por tiempo limitado (máximo 60 minutos). Queda auditado y el gimnasio recibe
                    un aviso. Los accesos vigentes están en{' '}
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
          </aside>
        )}
      </div>
    </div>
  );
}
