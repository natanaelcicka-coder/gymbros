import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CirclePause, Gift } from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, gymToday, invoiceStatusLabel, memberTenure } from '@gymbros/core';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { memberAvatarUrls } from '@/server/avatars';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { ArchiveMember } from './archive-member';
import { MemberInvite } from './member-invite';
import { ManualCheckin } from './manual-checkin';
import { MedicalForm } from './medical-form';
import { MemberNumber } from './member-number';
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
  // T61: la foto ayuda a la recepción a reconocer al socio. Si no subió ninguna, van las iniciales.
  const avatarUrl = member.linked ? ((await memberAvatarUrls(supabase, gym.gym_id, [id])).get(id) ?? null) : null;

  return (
    // En el celular, el espacio de abajo deja ver el final de la ficha por encima de la barra fija de acciones.
    <div className={`grid gap-6 ${canEdit ? 'max-md:pb-20' : ''}`}>
      <div className="grid gap-1">
        <Link
          className="inline-flex min-h-11 w-fit items-center text-sm underline md:min-h-0"
          href={`/panel/${slug}/socios`}
        >
          ← Socios
        </Link>
        <div className="flex items-center gap-3">
          <Avatar name={member.display_name} url={avatarUrl} className="size-14 text-lg" />
          <h1 className="text-2xl font-semibold">{member.display_name}</h1>
        </div>
        {/* Fija arriba de la barra de pestañas en el celular (fixed y no sticky: así en escritorio queda en su lugar de
            siempre, arriba). Cobrar y el check-in son solo de dueño y recepción. */}
        {canEdit && (
          <div className="fixed inset-x-0 bottom-[var(--tab-bar-h)] z-20 grid grid-cols-2 items-start gap-2 border-t bg-background px-4 py-3 print:hidden md:static md:grid-cols-1 md:justify-items-start md:gap-1 md:border-0 md:bg-transparent md:p-0">
            <ManualCheckin gymId={gym.gym_id} memberId={member.gym_member_id} />
            <Button
              asChild
              className="w-full max-md:rounded-full max-md:bg-brand max-md:font-semibold max-md:text-brand-foreground md:w-fit"
            >
              <Link href={'/panel/' + slug + '/cobros/registrar?socio=' + member.gym_member_id}>Cobrar</Link>
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <AccessBadge status={member.access_status} />
          <span className="text-sm text-muted-foreground">
            {member.status === 'active' ? 'Ficha activa' : 'Archivada'}
          </span>
          <span className="text-sm text-muted-foreground">{member.linked ? 'Tiene la app' : 'Sin cuenta'}</span>
        </div>
        <div className="grid gap-1 text-sm">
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

      <Card>
        <CardHeader>
          <CardTitle>Contacto</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {/* El entrenador no recibe datos de contacto (03 §5.3). */}
          {canEdit && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Teléfono:</span>
                {member.phone_hint ? (
                  <span className="font-mono">•••• {member.phone_hint}</span>
                ) : (
                  <span className="text-muted-foreground">sin cargar</span>
                )}
                {canEdit && member.phone_hint && <RevealPhone gymId={gym.gym_id} memberId={member.gym_member_id} />}
                {canEdit && member.linked && member.phone_hint && (
                  <VerifyPhone gymId={gym.gym_id} memberId={member.gym_member_id} />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Email:</span>
                <span>{member.email_hint ?? 'sin cargar'}</span>
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Apto físico:</span>
            <span>{member.medical_valid ? 'vigente' : 'vencido o sin cargar'}</span>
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
            {member.medical_expires_on && (
              <span className="text-muted-foreground">vence {formatDate(member.medical_expires_on)}</span>
            )}
          </div>
          {canEdit && !canMedical && (
            <PlanGate plan={gymPlan} feature="medical_clearance" slug={slug} isOwner={isOwner} />
          )}
        </CardContent>
      </Card>

      {canEdit && !member.linked && member.status === 'active' && (
        <Card>
          <CardHeader>
            <CardTitle>Invitar a la app</CardTitle>
          </CardHeader>
          <CardContent>
            <MemberInvite gymId={gym.gym_id} memberId={member.gym_member_id} />
          </CardContent>
        </Card>
      )}

      {isOwner && activePlans.length > 0 && !activeMembership && member.status === 'active' && (
        <Card>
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
        <Card>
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
                          Pausado del {formatDate(ms.paused_from!)} al {formatDate(ms.paused_until!)}
                        </span>
                      )}
                      {hasFreePass(ms, today) && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-xs font-semibold text-brand-foreground">
                          <Gift aria-hidden className="size-3.5" />
                          Pase libre del {formatDate(ms.free_from!)} al {formatDate(ms.free_until!)}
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
        <Card>
          <CardHeader>
            <CardTitle>Cuotas</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Período</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead>Monto</TableHead>
                  <TableHead>Saldo</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Ajustes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {member.invoices.map((invoice) => (
                  <TableRow key={invoice.invoice_id}>
                    <TableCell>{formatDate(invoice.period_start)}</TableCell>
                    <TableCell>{formatDate(invoice.due_date)}</TableCell>
                    <TableCell>{formatMoney(invoice.amount)}</TableCell>
                    <TableCell>{formatMoney(invoice.balance)}</TableCell>
                    <TableCell>{invoiceStatusLabel(invoice.status)}</TableCell>
                    <TableCell>
                      {isOwner && invoice.status !== 'void' && (
                        <InvoiceActions
                          gymId={gym.gym_id}
                          slug={slug}
                          memberId={member.gym_member_id}
                          invoiceId={invoice.invoice_id}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {member.credit != null && Number(member.credit) > 0 && (
              <p className="mt-2 text-sm">Saldo a favor: {formatMoney(member.credit)}</p>
            )}
          </CardContent>
        </Card>
      )}

      {member.payments && member.payments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Pagos</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {member.payments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-center gap-2">
                <span>{formatDate(gymToday(new Date(payment.paid_at)))}</span>
                <span>{formatMoney(payment.amount)}</span>
                <span className="text-muted-foreground">{METHOD[payment.method] ?? payment.method}</span>
                {payment.voided && <span className="text-sm text-destructive">anulado</span>}
                {canEdit && !payment.voided && (
                  <PaymentVoidForm
                    gymId={gym.gym_id}
                    slug={slug}
                    memberId={member.gym_member_id}
                    paymentId={payment.id}
                  />
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Últimos ingresos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {member.checkins.length === 0 ? (
            <p className="text-muted-foreground">Todavía no hizo check-in.</p>
          ) : (
            member.checkins.map((checkin) => (
              <div key={checkin.created_at} className="flex gap-2">
                <span>{formatDateTime(checkin.created_at)}</span>
                <span className="text-muted-foreground">{checkin.method === 'qr' ? 'QR' : 'manual'}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {autoNotices.length > 0 && (
        <Card>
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

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Ficha</CardTitle>
          </CardHeader>
          <CardContent>
            <ArchiveMember
              gymId={gym.gym_id}
              slug={slug}
              memberId={member.gym_member_id}
              archived={member.status === 'archived'}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
