import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Camera,
  CalendarCheck,
  ChevronRight,
  Dumbbell,
  Flame,
  Gift,
  History,
  IdCard,
  LayoutDashboard,
  Receipt,
  Search,
  Wallet,
} from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, gymToday, memberTenure } from '@gymbros/core';
import { Avatar } from '@/components/avatar';
import { DaysRing } from '@/components/days-ring';
import { GymBar } from '@/components/gym-bar';
import { BadgeCelebration } from '@/components/badge-celebration';
import { MedalsCard } from '@/components/medals-card';
import { STATUS_STYLE } from '@/components/member-card';
import { RenewInfo } from '@/components/renew-info';
import { WeekBars } from '@/components/week-bars';
import { activitySince, weekStreak, weeklyCounts } from '@/lib/activity';
import { daysLeft, memberStatus } from '@/lib/member-status';
import { createClient } from '@/lib/supabase/server';
import { ROLE_LABEL } from '@/app/(business)/panel/[slug]/nav';
import { getActiveGym } from '@/server/active-gym';
import { getMyChains } from '@/server/chains';
import { nextInvoice, openInvoices } from '@/server/athlete';
import { getMyBadges } from '@/server/badges';
import { getMyMemberCard } from '@/server/member-card';
import { getWorkspaces } from '@/server/workspaces';
import { TransferOffer, type TransferOfferRow } from './transfer-offer';

export const metadata: Metadata = { title: 'Inicio' };

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';
const ACTION = `flex min-h-16 items-center gap-4 rounded-2xl border bg-card px-4 py-3 hover:bg-accent ${FOCUS}`;
const ICON_BOX = 'grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground';

const QUICK = [
  { href: '/ejercicios', label: 'Ejercicios', Icon: Dumbbell },
  { href: '/cuotas', label: 'Mis cuotas', Icon: Receipt },
  { href: '#renovar', label: 'Cómo renovar', Icon: Wallet },
  { href: '/buscar', label: 'Otro gimnasio', Icon: Search },
];

export default async function InicioPage() {
  const [{ gyms, active }, workspace, chains] = await Promise.all([getActiveGym(), getWorkspaces(), getMyChains()]);
  const staff = workspace?.staff ?? [];

  if (!active) {
    // La PWA abre en /inicio (start_url): el staff sin membresía tiene que caer en su panel. También quien solo es
    // de una cadena (un supervisor de zona): /panel le lista sus cadenas.
    if (staff.length > 0 || chains.length > 0) redirect('/panel');
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-8">
        <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Pedile a tu gimnasio <span className="text-highlight">el link o el QR</span> para vincularte, o buscalo por su
          nombre. Cuando te acepten, acá vas a ver tus cuotas y tu check-in.
        </p>
        <Link
          className={`inline-flex min-h-11 w-fit items-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand/85 ${FOCUS}`}
          href="/buscar"
        >
          Buscar mi gimnasio
        </Link>
        <Link className={ACTION} href="/ejercicios">
          <Dumbbell aria-hidden className="size-5 text-highlight" />
          <span className="flex-1 font-semibold">Ejercicios</span>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      </main>
    );
  }

  const supabase = await createClient();
  // Ocho semanas de check-ins para el gráfico; el último aparte, por si vino hace más tiempo. La RLS limita a los suyos.
  const since = activitySince(gymToday());
  const [card, { data: recent }, { data: lastRow }, { data: transferRows }, badges] = await Promise.all([
    getMyMemberCard(active.gym_id),
    supabase.from('checkins').select('created_at').eq('gym_member_id', active.gym_member_id).gte('created_at', since),
    supabase
      .from('checkins')
      .select('created_at')
      .eq('gym_member_id', active.gym_member_id)
      .order('created_at', { ascending: false })
      .limit(1),
    // Pases a otro gimnasio de la cadena que esperan su respuesta (de cualquiera de sus gimnasios).
    supabase.rpc('my_member_transfers'),
    getMyBadges(active.gym_id),
  ]);
  const transfers = (transferRows ?? []) as unknown as TransferOfferRow[];
  const today = card?.today ?? gymToday();
  // Un entreno por día, como las insignias: dos check-ins el mismo día no suman dos.
  const stamps = [
    ...new Map((recent ?? []).map((row) => [gymToday(new Date(row.created_at)), row.created_at])).values(),
  ];
  const weeks = weeklyCounts(stamps, today);
  const thisMonth = stamps.filter((at) => gymToday(new Date(at)).slice(0, 7) === today.slice(0, 7)).length;
  const streak = weekStreak(weeks);
  const lastCheckin = lastRow?.[0]?.created_at ?? null;
  const next = nextInvoice(active);
  const pending = openInvoices(active).length;
  // Sin cuota abierta, el vencimiento que le importa es el del plan, que trae el carnet.
  const due = next?.due_date ?? card?.next_due_date ?? null;
  // Fechas ISO (aaaa-mm-dd) en la zona del gimnasio: se comparan como texto.
  const overdue = due !== null && card !== null && due < card.today;
  // El nombre sale del carnet, que ya se pide para el estado: sin consulta extra.
  const firstName = card?.display_name.trim().split(/\s+/)[0];
  const panelGym = staff.length === 1 ? staff[0] : undefined;
  const freePass = card?.free_pass ?? null;
  const status = card ? memberStatus(card) : null;
  const StatusIcon = status ? STATUS_STYLE[status.tone].Icon : null;
  // El período del anillo empieza en el vencimiento anterior (el de la cuota de antes de esta).
  const prevDue = due
    ? (active.invoices.filter((i) => i.status !== 'void' && i.due_date < due).at(-1)?.due_date ?? null)
    : null;
  const left = due ? daysLeft(due, today, prevDue) : null;

  const staffLink =
    staff.length > 0 || chains.length > 0 ? (
      <Link href={panelGym ? `/panel/${panelGym.slug}` : '/panel'} className={ACTION}>
        <span aria-hidden className={ICON_BOX}>
          <LayoutDashboard className="size-5" />
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="break-words font-semibold">
            {panelGym
              ? `Ir al panel de ${panelGym.gym_name}`
              : staff.length > 0
                ? 'Ir al panel de tus gimnasios'
                : 'Ir al panel de tus cadenas'}
          </span>
          <span className="text-xs text-muted-foreground">
            {panelGym
              ? `Lo ves porque sos ${(ROLE_LABEL[panelGym.role] ?? 'parte del equipo').toLowerCase()} ahí.`
              : 'Lo ves porque sos parte del equipo.'}{' '}
            Tus socios no lo ven.
          </span>
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    ) : null;
  return (
    <>
      <GymBar gyms={gyms} active={active} next="/inicio" />
      {/* Celular: una columna. Computadora: la cuota a la izquierda (queda a la vista al bajar) y el resto a la
          derecha. Las columnas son "contents" en el celular, así el orden de siempre no cambia. */}
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-6 md:max-w-2xl lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6 lg:px-6 lg:py-8">
        <div className="flex items-center gap-3 lg:col-span-2">
          <Avatar name={card?.display_name ?? 'Socio'} url={card?.avatar_url ?? null} className="size-12 text-base" />
          <div className="grid min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{firstName ? `Hola, ${firstName}` : 'Hola'}</h1>
            <p className="text-sm text-muted-foreground">
              Socio de {active.gym_name}
              {card?.member_since && ` desde ${memberTenure(card.member_since, today).since}`}
            </p>
          </div>
        </div>
        {transfers.map((offer) => (
          <TransferOffer key={offer.transfer_id} offer={offer} />
        ))}

        <div className="contents lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-5">
          <section
            aria-labelledby="cuota-titulo"
            className="grid gap-4 rounded-3xl bg-brand p-5 text-brand-foreground shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="cuota-titulo" className="text-sm font-semibold uppercase tracking-wider">
                Tu cuota
              </h2>
              {/* La misma frase que el carnet ("Pago atrasado", "Vence pronto"…), en una pastilla llena. */}
              {status && StatusIcon && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${STATUS_STYLE[status.tone].pill}`}
                >
                  <StatusIcon aria-hidden className="size-4" />
                  {status.title}
                </span>
              )}
            </div>

            {due && left ? (
              <div className="flex items-center gap-4">
                <DaysRing days={left.days} fraction={left.fraction} />
                <p className="grid min-w-0">
                  <span className="text-sm font-medium">{overdue ? 'Venció el' : 'Vence el'}</span>
                  <span className="text-3xl font-black leading-tight tabular-nums">{formatDate(due)}</span>
                  <span className="text-sm font-medium">
                    {left.days > 1
                      ? `Te quedan ${left.days} días`
                      : left.days === 1
                        ? 'Te queda 1 día'
                        : left.days === 0
                          ? 'Vence hoy'
                          : `Hace ${-left.days} ${left.days === -1 ? 'día' : 'días'}`}
                  </span>
                </p>
              </div>
            ) : (
              <p className="text-lg font-semibold">
                {/* Rojo sin cuota abierta es "sin plan" o "plan en pausa": "sin pendientes" al lado del rojo confunde. */}
                {card?.access_status === 'red'
                  ? 'No tenés un plan activo. Consultá en la recepción.'
                  : 'No tenés cuotas pendientes.'}
              </p>
            )}

            {(card || next) && (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {card && (
                  <div className="grid min-w-0 gap-0.5">
                    <dt className="opacity-80">Plan</dt>
                    <dd className="break-words font-semibold">{card.plan_name ?? 'Sin plan'}</dd>
                  </div>
                )}
                {next && (
                  <div className="grid min-w-0 gap-0.5">
                    <dt className="opacity-80">Saldo de esa cuota</dt>
                    <dd className="whitespace-nowrap font-semibold">{formatMoney(next.balance)}</dd>
                  </div>
                )}
              </dl>
            )}
            {pending > 1 && <p className="text-sm">Tenés {pending} cuotas pendientes.</p>}
            {card && freePass && (
              <p className="flex items-start gap-2 rounded-2xl bg-background p-3 text-sm text-foreground">
                <Gift aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  <span className="font-semibold">
                    {/* Sin "de N meses": la cuenta daba uno de menos en un pase dado un 29, 30 o 31. */}
                    Tenés un pase libre
                    {freePass.from > card.today && ` desde el ${formatDate(freePass.from)}`}.
                  </span>{' '}
                  Termina el {formatDate(freePass.until)}.
                </span>
              </p>
            )}

            <Link
              href="/carnet"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-foreground px-6 font-semibold text-brand hover:bg-brand-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
            >
              <IdCard aria-hidden className="size-5" />
              Mostrar carnet
            </Link>
          </section>

          {/* Solo para quien además trabaja en un gimnasio (los socios no lo ven). En computadora va bajo la cuota. */}
          {staffLink && <div className="hidden lg:block">{staffLink}</div>}
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <section aria-labelledby="actividad-titulo" className="grid gap-4 rounded-3xl border bg-card p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="actividad-titulo" className="text-lg font-semibold">
                Tu actividad
              </h2>
              <span className="text-xs text-muted-foreground">últimas 8 semanas</span>
            </div>
            <dl className="grid grid-cols-3 gap-2">
              {[
                {
                  Icon: CalendarCheck,
                  label: 'Este mes',
                  value: thisMonth,
                  hint: thisMonth === 1 ? 'entreno' : 'entrenos',
                },
                { Icon: Flame, label: 'Racha', value: streak, hint: streak === 1 ? 'semana' : 'semanas' },
                {
                  Icon: History,
                  label: 'Último',
                  value: lastCheckin ? formatDate(gymToday(new Date(lastCheckin))).slice(0, 5) : '—',
                  hint: lastCheckin ? formatDateTime(lastCheckin).slice(-5) : 'sin visitas',
                },
              ].map(({ Icon, label, value, hint }) => (
                <div key={label} className="grid min-w-0 gap-1 rounded-2xl bg-muted p-2 min-[370px]:p-3">
                  <dt className="flex min-w-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    {label}
                  </dt>
                  <dd className="grid">
                    <span className="text-2xl font-black leading-none tabular-nums">{value}</span>
                    <span className="text-xs text-muted-foreground">{hint}</span>
                  </dd>
                </div>
              ))}
            </dl>
            {stamps.length === 0 ? (
              <p className="rounded-2xl bg-muted p-4 text-center text-sm text-muted-foreground">
                Escaneá con la cámara el QR de recepción. Acá vas a ver tus visitas de cada semana.
              </p>
            ) : (
              <WeekBars weeks={weeks} caption="Check-ins por semana" />
            )}
          </section>

          {card && !card.avatar_url && (
            <Link href="/perfil#foto" className={`${ACTION}`}>
              <span aria-hidden className={ICON_BOX}>
                <Camera className="size-5" />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="font-semibold">Subí tu foto de perfil</span>
                <span className="text-xs text-muted-foreground">
                  Aparece en tu carnet y la recepción te reconoce de un vistazo.
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          )}

          {badges && badges.badges.length > 0 && <MedalsCard badges={badges.badges} />}

          <nav aria-label="Accesos rápidos" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {QUICK.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex min-h-24 flex-col justify-between gap-2 rounded-2xl border bg-card p-3 text-sm font-semibold leading-tight hover:bg-accent ${FOCUS}`}
              >
                <span aria-hidden className={ICON_BOX}>
                  <Icon className="size-5" />
                </span>
                {label}
              </Link>
            ))}
          </nav>

          {/* scroll-mt: que la barra fija de arriba no tape el título al saltar desde el acceso rápido. */}
          <section
            id="renovar"
            aria-labelledby="renovar-titulo"
            className="grid scroll-mt-24 gap-4 rounded-3xl border bg-card p-5"
          >
            <h2 id="renovar-titulo" className="text-lg font-semibold">
              Cómo renovar
            </h2>
            <RenewInfo instructions={active.payment_instructions} />
          </section>
          {/* En el celular, al final: mismo orden para la vista, el teclado y el lector de pantalla. */}
          {staffLink && <div className="lg:hidden">{staffLink}</div>}
        </div>
      </main>
      {/* Insignias ganadas que todavía no festejó (por ejemplo, con un check-in de la recepción). */}
      {badges && badges.unseen.length > 0 && <BadgeCelebration gymId={active.gym_id} earned={badges.unseen} />}
    </>
  );
}
