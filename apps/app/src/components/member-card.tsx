import Link from 'next/link';
import { AlertTriangle, Camera, CheckCircle2, ChevronRight, Gift, XCircle } from 'lucide-react';
import { formatMemberNumber, memberTenure } from '@gymbros/core';
import { Avatar } from '@/components/avatar';
import { LiveClock } from '@/components/live-clock';
import { memberStatus, type MemberStatus } from '@/lib/member-status';

export type MemberCardData = {
  gym_name: string;
  slug: string;
  logo_url: string | null;
  member_number: number;
  display_name: string;
  avatar_url: string | null;
  member_since: string;
  today: string;
  access_status: string;
  plan_name: string | null;
  next_due_date: string | null;
  gymbros_mark: boolean; // true sin custom_branding (Free)
  // Vigente o programado; until es el primer día que se vuelve a cobrar.
  free_pass?: { from: string; until: string; months: number } | null;
};

// Fondo lleno: la recepción lo lee de lejos. Al día va con la marca (lima y negro, invertido respecto del carnet,
// que es negro en claro y lima en oscuro); los avisos, en tonos oscuros fijos con blanco, que contrastan con los dos.
// pill: la pastilla de Inicio, que va sobre lima en los dos temas.
const LATE = {
  Icon: XCircle,
  band: 'bg-[#b42318] text-white',
  pill: 'bg-[#b42318] text-white',
  ring: 'ring-destructive',
};
export const STATUS_STYLE: Record<
  MemberStatus['tone'],
  { Icon: typeof CheckCircle2; band: string; pill: string; ring: string }
> = {
  ok: {
    Icon: CheckCircle2,
    band: 'bg-brand text-brand-foreground dark:bg-[#0b0b0b] dark:text-brand',
    pill: 'bg-[#0b0b0b] text-brand',
    ring: 'ring-brand',
  },
  soon: { Icon: AlertTriangle, band: 'bg-[#9a4708] text-white', pill: 'bg-[#9a4708] text-white', ring: 'ring-warning' },
  late: LATE,
  none: LATE,
};

/**
 * Carnet del socio (T63). Es el único lugar con su estética: los colores salen de los tokens
 * (primary y brand), así que cambia solo cuando cambia la identidad. Sin QR fijo: el check-in es con
 * el QR rotativo de la recepción, para que no se pueda pasar una captura.
 */
export function MemberCard({ card }: { card: MemberCardData }) {
  const tenure = memberTenure(card.member_since, card.today);
  const status = memberStatus(card);
  const style = STATUS_STYLE[status.tone];
  const Icon = status.title === 'Pase libre' ? Gift : style.Icon;
  const rows: [string, string][] = [
    ['Plan', card.plan_name ?? 'Sin plan'],
    ['Socio desde', tenure.since],
    ['Antigüedad', tenure.tenure],
  ];

  return (
    <article
      aria-label={`Carnet de ${card.display_name} en ${card.gym_name}: ${status.title}`}
      // min-w-0 y grid-cols-1: sin esto, un nombre largo ensancha el carnet en vez de cortarse.
      // El borde de color repite el estado alrededor de todo el carnet, por si la banda queda tapada por un dedo.
      className={`relative isolate grid min-w-0 grid-cols-1 gap-6 overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground shadow-lg ring-4 ring-offset-4 ring-offset-background ${style.ring}`}
    >
      {/* Adorno: dos círculos suaves para que no sea un bloque plano. */}
      <span
        aria-hidden
        className="absolute -right-16 -top-16 -z-10 size-48 rounded-full bg-primary-foreground/[0.06]"
      />
      <span
        aria-hidden
        className="absolute -bottom-24 -left-10 -z-10 size-56 rounded-full bg-primary-foreground/[0.04]"
      />
      <header className="flex items-center justify-between gap-4 border-b border-primary-foreground/15 pb-4">
        <span className="flex min-w-0 items-center gap-2.5">
          {card.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element -- logo público y chico
            <img src={card.logo_url} alt="" className="size-8 shrink-0 rounded-lg bg-primary-foreground object-cover" />
          )}
          <span className="truncate text-xs font-semibold uppercase tracking-wider">{card.gym_name}</span>
        </span>
        <span className="shrink-0 rounded-full bg-primary-foreground/15 px-3 py-1 text-xs font-semibold tabular-nums">
          Socio {formatMemberNumber(card.member_number)}
        </span>
      </header>

      <section
        aria-label="Estado de la cuota"
        className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 ${style.band}`}
      >
        <Icon aria-hidden className="size-7 shrink-0" strokeWidth={2.25} />
        <span className="grid min-w-0 gap-0.5">
          <span className="text-lg font-black uppercase leading-none tracking-tight">{status.title}</span>
          <span className="text-xs font-medium leading-snug">{status.detail}</span>
        </span>
      </section>

      {/* Reloj con segundos: una captura de pantalla no avanza, así la recepción sabe que el carnet es de ahora. */}
      <p className="-mt-3 flex items-center justify-between gap-3 px-1 text-xs">
        <span className="flex items-center gap-2 font-semibold uppercase tracking-wider opacity-75">
          <span aria-hidden className="relative flex size-2">
            <span className="absolute inset-0 rounded-full bg-brand motion-safe:animate-ping dark:bg-brand-foreground" />
            <span className="relative size-2 rounded-full bg-brand dark:bg-brand-foreground" />
          </span>
          En vivo
        </span>
        <LiveClock className="text-base font-bold" />
      </p>

      <div className="flex items-center gap-4">
        <Avatar
          name={card.display_name}
          url={card.avatar_url}
          className="size-16 border-2 border-primary-foreground/30 text-lg"
        />
        <div className="grid min-w-0 gap-1.5">
          {/* Dos renglones antes de cortar: un apellido compuesto no debería perderse. */}
          <p className="line-clamp-2 break-words text-xl font-bold leading-tight">{card.display_name}</p>
          <p className="truncate text-sm opacity-75">@{card.slug}</p>
        </div>
      </div>

      {!card.avatar_url && (
        <Link
          href="/perfil#foto"
          className="-mt-2 flex items-center gap-3 rounded-2xl border border-dashed border-primary-foreground/30 px-4 py-3 text-sm hover:bg-primary-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
        >
          <Camera aria-hidden className="size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Subí tu foto</span>
            <span className="block text-xs opacity-75">Así la recepción te reconoce de un vistazo.</span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      )}

      <dl className="grid text-sm">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-4 border-t border-primary-foreground/15 py-2.5 first:border-t-0 first:pt-0"
          >
            <dt className="shrink-0 opacity-75">{label}</dt>
            <dd className="min-w-0 text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <footer className="grid gap-3">
        <details className="group rounded-2xl bg-primary-foreground/10 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            Cómo hacer check-in
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-4 shrink-0 transition-transform group-open:rotate-180"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m4 6 4 4 4-4" />
            </svg>
          </summary>
          <p className="px-4 pb-4 leading-relaxed opacity-90">
            Abrí la cámara del celular y apuntá al QR de la recepción. El código cambia cada 30 segundos.
          </p>
        </details>
        {card.gymbros_mark && <p className="text-center text-[11px] opacity-60">Hecho con GymBrOS</p>}
      </footer>
    </article>
  );
}
