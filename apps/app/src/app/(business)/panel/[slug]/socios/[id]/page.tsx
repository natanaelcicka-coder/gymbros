import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Ban,
  Banknote,
  CalendarCheck,
  CheckCircle2,
  CircleDashed,
  CirclePause,
  Clock,
  Gift,
  HeartPulse,
  History,
  Mail,
  Phone,
  Receipt,
  Wallet,
  XCircle,
} from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, gymToday, invoiceStatusLabel, memberTenure } from '@gymbros/core';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import { PlanGate } from '@/components/plan-gate';
import { WeekBars } from '@/components/week-bars';
import { activitySince, weeklyCounts } from '@/lib/activity';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { memberAvatarUrls } from '@/server/avatars';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { ArchiveMember } from './archive-member';
import { ClearPhoneVerification } from './clear-phone-verification';
import { MemberInvite } from './member-invite';
import { ManualCheckin } from './manual-checkin';
import { MedicalForm } from './medical-form';
import { MemberNumber } from './member-number';
import { TransferMember } from './transfer-member';
import { UnlinkMember } from './unlink-member';
import { pendingTransferOf, transferTargets } from './transfer-targets';
import { AssignPlanForm, InvoiceActions, MembershipActions, PaymentVoidForm } from './membership-forms';
import { VerifyPhone } from './verify-phone';
import { RevealPhone } from './reveal-phone';

export const metadata: Metadata = { title: 'Ficha del socio' };

type Member = {
  gym_member_id: string;
  display_name: string;
  status: string;
  linked: boolean;
  phone_hint: string | null;
  email_hint: string | null;
  access_status: string;
  medical_valid: boolean;
  medical_expires_on?: string | null;
  viewer_role: string;
  credit?: string;
  memberships?: {
    membership_id: string;
    plan_name: string;
    status: string;
    start_date: string;
    cancel_effective_date?: string | null;
    paused_from?: string | null;
    paused_until?: string | null;
    free_from?: string | null;
    free_until?: string | null;
  }[];
  invoices?: {
    invoice_id: string;
    period_start: string;
    due_date: string;
    amount: string;
    adjustments?: string;
    balance: string;
    status: string;
  }[];
  payments?: { id: string; amount: string; method: string; paid_at: string; voided: boolean }[];
  checkins: { created_at: string; method: string }[];
};

// La pausa rige hasta el día anterior a paused_until; una programada a futuro también se puede quitar.
const isPaused = (ms: { paused_from?: string | null; paused_until?: string | null }, today: string) =>
  !!ms.paused_from && !!ms.paused_until && ms.paused_until > today;

// Vigente o programado: free_until es el primer día que se vuelve a cobrar.
const hasFreePass = (ms: { free_until?: string | null }, today: string) => !!ms.free_until && ms.free_until > today;

const METHOD: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  mercadopago_gym: 'Mercado Pago del gimnasio',
  card: 'Tarjeta',
  other: 'Otro',
};

export default async function MemberPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_gym_member', { p_gym_id: gym.gym_id, p_member_id: id });
  if (error || !data) notFound();
  const member = data as unknown as Member;
  const canEdit = member.viewer_role === 'owner' || member.viewer_role === 'reception';
  const isOwner = member.viewer_role === 'owner';
  // Bajar de plan no esconde nada: el estado y el archivo del apto se siguen viendo; solo no se carga uno nuevo.
  const gymPlan = canEdit ? await getGymPlan(gym.gym_id) : null;
  const canMedical = canEdit && canUse(gymPlan, 'medical_clearance');
  const today = gymToday();
  const activePlans = isOwner
    ? ((await supabase.from('gym_plans').select('id, name').eq('gym_id', gym.gym_id).eq('active', true).order('name'))
        .data ?? [])
    : [];
  const activeMembership = (member.memberships ?? []).find((ms) => ms.status === 'active');
  // El archivo del apto es dato de salud: la RLS solo lo deja leer al dueño.
  const medicalFiles = isOwner
    ? await supabase
        .from('medical_clearances')
        .select('id')
        .eq('gym_id', gym.gym_id)
        .eq('gym_member_id', member.gym_member_id)
        .not('file_path', 'is', null)
        .limit(1)
    : null;
  const hasMedicalFile = (medicalFiles?.data?.length ?? 0) > 0;

  // T60: número y antigüedad. "Socio desde" es la primera membresía; sin membresías, el alta de la ficha.
  const [{ data: numberRow }, { data: firstMembership }] = await Promise.all([
    supabase.from('gym_members').select('member_number, created_at').eq('id', id).eq('gym_id', gym.gym_id).single(),
    supabase.from('memberships').select('start_date').eq('gym_member_id', id).order('start_date').limit(1),
  ]);
  const sinceDate =
    firstMembership?.[0]?.start_date ??
    (numberRow
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
          new Date(numberRow.created_at),
        )
      : null);
  const tenure = sinceDate ? memberTenure(sinceDate, today) : null;
  // P6: historial de avisos automáticos, sin el texto (la RLS lo deja leer al dueño y a la recepción).
  const autoNotices = canEdit
    ? ((
        await supabase
          .from('auto_notice_log')
          .select('id, rule, sent_on')
          .eq('gym_id', gym.gym_id)
          .eq('gym_member_id', member.gym_member_id)
          .order('sent_on', { ascending: false })
          .limit(10)
      ).data ?? [])
    : [];
  // Cadenas: el pase a otro gimnasio es de dueño o recepción de acá que además sea titular o dueño de la cadena.
  const targets = canEdit ? await transferTargets(supabase, gym.gym_id) : [];
  // El pase que espera respuesta: se ve (y se cancela) aunque la cadena esté en solo lectura.
  const pendingTransfer = canEdit ? await pendingTransferOf(supabase, gym.gym_id, member.gym_member_id) : null;
  // T61: la foto ayuda a la recepción a reconocer al socio. Si no subió ninguna, van las iniciales.
  const avatarUrl = member.linked ? ((await memberAvatarUrls(supabase, gym.gym_id, [id])).get(id) ?? null) : null;

  // Asistencia: ocho semanas de check-ins para el gráfico (la RLS deja leerlos al staff del gimnasio).
  const { data: recent } = await supabase
    .from('checkins')
    .select('created_at')
    .eq('gym_id', gym.gym_id)
    .eq('gym_member_id', member.gym_member_id)
    .gte('created_at', activitySince(today));
  const weeks = weeklyCounts(
    (recent ?? []).map((row) => row.created_at),
    today,
  );
  const visits = (recent ?? []).length;
  const unpaid = (member.invoices ?? []).filter((i) => i.status === 'open' || i.status === 'partial');
  const overdue = unpaid.filter((i) => i.due_date < today).length;
  const lastCheckin = member.checkins[0]?.created_at ?? null;

  return (
    // En el celular, el espacio de abajo deja ver el final de la ficha por encima de la barra fija de acciones.
    <div className={`grid grid-cols-[minmax(0,1fr)] gap-5 ${canEdit ? 'max-md:pb-20' : ''}`}>
      <Link
        className="inline-flex min-h-11 w-fit items-center text-sm underline md:min-h-0"
        href={`/panel/${slug}/socios`}
      >
        ← Socios
      </Link>

      {/* Identidad: foto, nombre, estado y número. */}
      <section className="grid gap-4 rounded-3xl border bg-card p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
        <div className="flex min-w-0 items-start gap-4">
          <Avatar name={member.display_name} url={avatarUrl} className="size-16 shrink-0 text-xl" />
          <div className="grid min-w-0 gap-2">
            <h1 className="text-2xl font-bold leading-tight break-words">{member.display_name}</h1>
            <ul className="flex flex-wrap gap-1.5 text-sm">
              <li className="rounded-full bg-muted px-2.5 py-0.5">
                <AccessBadge status={member.access_status} />
              </li>
              <li className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                {member.status === 'active' ? 'Ficha activa' : 'Archivada'}
              </li>
              <li className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                {member.linked ? 'Tiene la app' : 'Sin cuenta en la app'}
              </li>
            </ul>
            <div className="grid gap-0.5 text-sm">
              {numberRow && (
                <MemberNumber
                  gymId={gym.gym_id}
                  slug={slug}
                  memberId={member.gym_member_id}
                  number={numberRow.member_number}
                  canChange={isOwner}
                />
              )}
              {tenure && (
                <p className="text-muted-foreground">
                  Socio desde {tenure.since} · {tenure.tenure}
                </p>
              )}
            </div>
          </div>
        </div>
        {/* Fija arriba de la barra de pestañas en el celular (fixed y no sticky: así en escritorio queda en su lugar de
            siempre, arriba). Cobrar y el check-in son solo de dueño y recepción. */}
        {canEdit && (
          <div className="fixed inset-x-0 bottom-[var(--tab-bar-h)] z-20 grid grid-cols-2 items-start gap-2 border-t bg-background px-4 py-3 print:hidden md:static md:grid-cols-1 md:justify-items-stretch md:gap-2 md:border-0 md:bg-transparent md:p-0">
            <Button
              asChild
              className="w-full rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/85 md:order-first"
            >
              <Link href={'/panel/' + slug + '/cobros/registrar?socio=' + member.gym_member_id}>Cobrar</Link>
            </Button>
            <ManualCheckin gymId={gym.gym_id} memberId={member.gym_member_id} />
          </div>
        )}
      </section>

      {/* Lo que la recepción mira de un vistazo. */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          Icon={Receipt}
          label="Cuotas por pagar"
          value={String(unpaid.length)}
          hint={
            overdue > 0
              ? `${overdue} ${overdue === 1 ? 'vencida' : 'vencidas'}`
              : unpaid.length
                ? 'ninguna vencida'
                : 'al día'
          }
          tone={overdue > 0 ? 'danger' : 'plain'}
        />
        <Stat
          Icon={CalendarCheck}
          label="Ingresos en 8 semanas"
          value={String(visits)}
          hint={
            visits === 0
              ? 'no vino'
              : `${(visits / 8).toLocaleString('es-AR', { maximumFractionDigits: 1 })} por semana`
          }
        />
        <Stat
          Icon={History}
          label="Último ingreso"
          value={lastCheckin ? formatDate(gymToday(new Date(lastCheckin))).slice(0, 5) : '—'}
          hint={lastCheckin ? formatDateTime(lastCheckin) : 'todavía no vino'}
        />
        <Stat
          Icon={Wallet}
          label="Plan"
          value={activeMembership?.plan_name ?? 'Sin plan'}
          hint={
            member.credit != null && Number(member.credit) > 0
              ? `Saldo a favor: ${formatMoney(member.credit)}`
              : activeMembership
                ? `desde ${formatDate(activeMembership.start_date)}`
                : 'asignale uno'
          }
          small
        />
      </dl>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Asistencia</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm [&>*]:min-w-0">
            {visits === 0 ? (
              <p className="rounded-2xl bg-muted p-4 text-center text-muted-foreground">
                No hizo check-in en las últimas 8 semanas.
              </p>
            ) : (
              <WeekBars weeks={weeks} caption="Check-ins por semana" />
            )}
            {member.checkins.length > 0 && (
              <details className="group">
                <summary className="w-fit cursor-pointer text-xs font-semibold text-muted-foreground hover:underline">
                  Ver los últimos ingresos
                </summary>
                <ul className="mt-2 grid gap-1">
                  {member.checkins.map((checkin) => (
                    <li
                      key={checkin.created_at}
                      className="flex items-center justify-between gap-2 border-b py-1.5 last:border-0"
                    >
                      <span>{formatDateTime(checkin.created_at)}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {checkin.method === 'qr' ? 'QR' : 'Manual'}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Contacto</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm [&>*]:min-w-0">
            {/* El entrenador no recibe datos de contacto (03 §5.3). */}
            {canEdit && (
              <>
                <div className="grid min-w-0 gap-2 rounded-2xl bg-muted p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Phone aria-hidden className="size-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Teléfono</span>
                    {member.phone_hint ? (
                      <span className="font-mono font-semibold">•••• {member.phone_hint}</span>
                    ) : (
                      <span className="text-muted-foreground">sin cargar</span>
                    )}
                  </div>
                  {member.phone_hint && <RevealPhone gymId={gym.gym_id} memberId={member.gym_member_id} />}
                  {member.linked && member.phone_hint && (
                    <VerifyPhone gymId={gym.gym_id} memberId={member.gym_member_id} />
                  )}
                  {isOwner && member.linked && member.phone_hint && (
                    <ClearPhoneVerification gymId={gym.gym_id} slug={slug} memberId={member.gym_member_id} />
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl bg-muted p-3">
                  <Mail aria-hidden className="size-4 text-muted-foreground" />
                  <span className="text-muted-foreground">Email</span>
                  <span className="min-w-0 break-all font-semibold">{member.email_hint ?? 'sin cargar'}</span>
                </div>
              </>
            )}
            <div className="grid min-w-0 gap-2 rounded-2xl bg-muted p-3">
              <div className="flex flex-wrap items-center gap-2">
                <HeartPulse aria-hidden className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">Apto físico</span>
                <span className="font-semibold">{member.medical_valid ? 'vigente' : 'vencido o sin cargar'}</span>
                {member.medical_expires_on && (
                  <span className="text-muted-foreground">· vence {formatDate(member.medical_expires_on)}</span>
                )}
              </div>
              {(canMedical || hasMedicalFile) && (
                <div className="flex flex-wrap items-center gap-2">
                  {canMedical && <MedicalForm gymId={gym.gym_id} memberId={member.gym_member_id} />}
                  {hasMedicalFile && (
                    <a
                      className="text-sm underline"
                      href={`/panel/${slug}/socios/${member.gym_member_id}/apto`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ver archivo
                    </a>
                  )}
                </div>
              )}
            </div>
            {canEdit && !canMedical && (
              <PlanGate plan={gymPlan} feature="medical_clearance" slug={slug} isOwner={isOwner} />
            )}
          </CardContent>
        </Card>
      </div>

      {canEdit && !member.linked && member.status === 'active' && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Invitar a la app</CardTitle>
          </CardHeader>
          <CardContent>
            <MemberInvite gymId={gym.gym_id} memberId={member.gym_member_id} />
          </CardContent>
        </Card>
      )}

      {isOwner && activePlans.length > 0 && !activeMembership && member.status === 'active' && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Asignar un plan</CardTitle>
          </CardHeader>
          <CardContent>
            <AssignPlanForm
              gymId={gym.gym_id}
              slug={slug}
              memberId={member.gym_member_id}
              plans={activePlans}
              today={today}
            />
          </CardContent>
        </Card>
      )}

      {member.memberships && member.memberships.length > 0 && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Planes</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 text-sm">
            {member.memberships.map((ms) => (
              <div key={ms.membership_id} className="grid gap-3">
                <div className="grid gap-1.5">
                  <p className="text-base font-semibold">{ms.plan_name}</p>
                  <p className="text-muted-foreground">
                    {ms.status === 'active' ? 'Activo' : 'Dado de baja'} · desde {formatDate(ms.start_date)}
                    {ms.status === 'active' &&
                      ms.cancel_effective_date &&
                      ` · hasta ${formatDate(ms.cancel_effective_date)}`}
                  </p>
                  {ms.status === 'active' && (isPaused(ms, today) || hasFreePass(ms, today)) && (
                    <div className="flex flex-wrap gap-2">
                      {/* Nunca solo color: ícono + texto (AGENTS.md §3). */}
                      {isPaused(ms, today) && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
                          <CirclePause aria-hidden className="size-3.5" />
                          Pausado desde el {formatDate(ms.paused_from!)} · vuelve el {formatDate(ms.paused_until!)}
                        </span>
                      )}
                      {hasFreePass(ms, today) && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-xs font-semibold text-brand-foreground">
                          <Gift aria-hidden className="size-3.5" />
                          Pase libre desde el {formatDate(ms.free_from!)} · vuelve a pagar el{' '}
                          {formatDate(ms.free_until!)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                {/* Con la baja ya programada (o pasándose de plan) no se pausa ni se mueve la fecha: la base
                    solo deja adelantarla y acá no hace falta. */}
                {isOwner && ms.status === 'active' && !ms.cancel_effective_date && (
                  <MembershipActions
                    gymId={gym.gym_id}
                    slug={slug}
                    memberId={member.gym_member_id}
                    membershipId={ms.membership_id}
                    paused={isPaused(ms, today)}
                    freePass={hasFreePass(ms, today)}
                    today={today}
                  />
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {member.invoices && member.invoices.length > 0 && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Cuotas</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {/* Tarjetas y no tabla: en el celular la tabla se cortaba y escondía el estado. */}
            <ul aria-label="Cuotas" className="grid gap-2">
              {member.invoices.map((invoice) => {
                const late = (invoice.status === 'open' || invoice.status === 'partial') && invoice.due_date < today;
                const state = late
                  ? INVOICE_STATE.overdue
                  : (INVOICE_STATE[invoice.status as keyof typeof INVOICE_STATE] ?? INVOICE_STATE.open);
                return (
                  <li key={invoice.invoice_id} className="grid gap-2 rounded-2xl border p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="grid gap-0.5">
                        <p className="font-semibold">Período {formatDate(invoice.period_start)}</p>
                        <p className="text-muted-foreground">
                          {late ? 'Venció' : 'Vence'} el {formatDate(invoice.due_date)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${state.pill}`}
                      >
                        <state.Icon aria-hidden className="size-3.5" />
                        {late ? 'Vencida' : invoiceStatusLabel(invoice.status)}
                      </span>
                    </div>
                    <dl className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-muted px-3 py-1.5">
                        <dt className="text-xs text-muted-foreground">Monto</dt>
                        <dd className="font-semibold tabular-nums">{formatMoney(invoice.amount)}</dd>
                      </div>
                      {/* Recargos y descuentos: sin esto Monto y Saldo no cierran. */}
                      {invoice.adjustments != null && Number(invoice.adjustments) !== 0 && (
                        <div className="rounded-xl bg-muted px-3 py-1.5">
                          <dt className="text-xs text-muted-foreground">Ajustes</dt>
                          <dd className="font-semibold tabular-nums">
                            {Number(invoice.adjustments) > 0 && '+'}
                            {formatMoney(invoice.adjustments)}
                          </dd>
                        </div>
                      )}
                      <div className="rounded-xl bg-muted px-3 py-1.5">
                        <dt className="text-xs text-muted-foreground">Saldo</dt>
                        <dd className="font-semibold tabular-nums">{formatMoney(invoice.balance)}</dd>
                      </div>
                    </dl>
                    {isOwner && invoice.status !== 'void' && (
                      <InvoiceActions
                        gymId={gym.gym_id}
                        slug={slug}
                        memberId={member.gym_member_id}
                        invoiceId={invoice.invoice_id}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            {member.credit != null && Number(member.credit) > 0 && (
              <p className="rounded-xl bg-accent px-3 py-2 text-accent-foreground">
                Saldo a favor: <span className="font-semibold">{formatMoney(member.credit)}</span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {member.payments && member.payments.length > 0 && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Pagos</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <ul className="grid gap-2">
              {member.payments.map((payment) => (
                <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border p-3">
                  <span
                    aria-hidden
                    className={`grid size-9 place-items-center rounded-xl ${payment.voided ? 'bg-muted text-muted-foreground' : 'bg-success/10 text-success'}`}
                  >
                    <Banknote className="size-4" />
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className={`font-semibold tabular-nums ${payment.voided ? 'line-through opacity-60' : ''}`}>
                      {formatMoney(payment.amount)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(gymToday(new Date(payment.paid_at)))} · {METHOD[payment.method] ?? payment.method}
                    </span>
                  </span>
                  {payment.voided && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                      <Ban aria-hidden className="size-3.5" />
                      Anulado
                    </span>
                  )}
                  {canEdit && !payment.voided && (
                    <PaymentVoidForm
                      gymId={gym.gym_id}
                      slug={slug}
                      memberId={member.gym_member_id}
                      paymentId={payment.id}
                    />
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {autoNotices.length > 0 && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Avisos automáticos enviados</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {autoNotices.map((notice) => (
              <div key={notice.id} className="flex gap-2">
                <span>{formatDate(notice.sent_on)}</span>
                <span className="text-muted-foreground">
                  {notice.rule === 'inactive' ? 'Te esperamos' : 'Bienvenida'}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {(targets.length > 0 || pendingTransfer) && (
        <TransferMember
          gymId={gym.gym_id}
          slug={slug}
          memberId={member.gym_member_id}
          memberName={member.display_name}
          linked={member.linked}
          active={member.status === 'active'}
          hasActivePlan={!!activeMembership}
          targets={targets}
          pending={pendingTransfer}
        />
      )}

      {canEdit && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Ficha</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ArchiveMember
              gymId={gym.gym_id}
              slug={slug}
              memberId={member.gym_member_id}
              archived={member.status === 'archived'}
            />
            {/* Deshace un vínculo que no era del socio: solo el dueño, también con la ficha archivada. */}
            {isOwner && (
              <UnlinkMember gymId={gym.gym_id} slug={slug} memberId={member.gym_member_id} linked={member.linked} />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Nunca solo color: ícono + texto (AGENTS.md §3).
const INVOICE_STATE = {
  open: { Icon: Clock, pill: 'bg-accent text-accent-foreground' },
  partial: { Icon: CircleDashed, pill: 'bg-warning/15 text-warning' },
  paid: { Icon: CheckCircle2, pill: 'bg-success/10 text-success' },
  void: { Icon: Ban, pill: 'bg-muted text-muted-foreground' },
  overdue: { Icon: XCircle, pill: 'bg-destructive/10 text-destructive' },
} satisfies Record<string, { Icon: typeof Receipt; pill: string }>;

/** Un número de la ficha: etiqueta, valor grande y una aclaración. */
function Stat({
  Icon,
  label,
  value,
  hint,
  tone = 'plain',
  small,
}: {
  Icon: typeof Receipt;
  label: string;
  value: string;
  hint: string;
  tone?: 'plain' | 'danger';
  small?: boolean;
}) {
  return (
    <div
      className={`grid min-w-0 gap-1 rounded-3xl border bg-card p-4 ${tone === 'danger' ? 'border-destructive/50' : ''}`}
    >
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden className="size-4 shrink-0" />
        {label}
      </dt>
      <dd className="grid min-w-0">
        <span className={`font-black leading-tight break-words ${small ? 'text-lg' : 'text-3xl tabular-nums'}`}>
          {value}
        </span>
        <span
          className={`truncate text-xs ${tone === 'danger' ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}
        >
          {hint}
        </span>
      </dd>
    </div>
  );
}
