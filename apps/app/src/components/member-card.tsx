import { formatDate, formatMemberNumber, memberTenure } from '@gymbros/core';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';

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

/**
 * Carnet del socio (T63). Es el único lugar con su estética: los colores salen de los tokens
 * (primary y brand), así que cambia solo cuando cambia la identidad. Sin QR fijo: el check-in es con
 * el QR rotativo de la recepción, para que no se pueda pasar una captura.
 */
export function MemberCard({ card }: { card: MemberCardData }) {
  const tenure = memberTenure(card.member_since, card.today);
  const rows: [string, string][] = [
    ['Socio desde', tenure.since],
    ['Antigüedad', tenure.tenure],
    ['Plan', card.plan_name ?? 'Sin plan'],
  ];
  if (card.next_due_date) rows.push(['Próximo vencimiento', formatDate(card.next_due_date)]);

  return (
    <article
      aria-label={`Carnet de ${card.display_name} en ${card.gym_name}`}
      // min-w-0 y grid-cols-1: sin esto, un nombre largo ensancha el carnet en vez de cortarse.
      className="grid min-w-0 grid-cols-1 gap-6 overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground shadow-lg"
    >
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
        {/* El semáforo va sobre fondo claro para que sus colores se lean igual que en el resto de la app. */}
        <span className="flex w-fit items-center rounded-full bg-background px-3 py-1.5">
          <AccessBadge status={card.access_status} />
        </span>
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
