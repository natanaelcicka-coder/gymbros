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
};

/**
 * Carnet del socio (T63). Es el único lugar con su estética: los colores salen de los tokens
 * (primary y brand), así que cambia solo cuando cambia la identidad. Sin QR fijo: el check-in es con
 * el QR rotativo de la recepción, para que no se pueda pasar una captura.
 */
export function MemberCard({ card }: { card: MemberCardData }) {
  const tenure = memberTenure(card.member_since, card.today);

  return (
    <article
      aria-label={`Carnet de ${card.display_name} en ${card.gym_name}`}
      // min-w-0 y grid-cols-1: sin esto, un nombre largo ensancha el carnet en vez de cortarse con "…".
      className="relative grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-3xl bg-primary p-5 text-primary-foreground shadow-lg"
    >
      <header className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-[0.16em]">
        <span className="flex min-w-0 items-center gap-2">
          {card.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element -- logo público y chico
            <img src={card.logo_url} alt="" className="size-7 shrink-0 rounded-lg bg-primary-foreground object-cover" />
          )}
          <span className="truncate">{card.gym_name}</span>
        </span>
        <span className="shrink-0 font-mono">Socio {formatMemberNumber(card.member_number)}</span>
      </header>

      <div className="flex items-center gap-4">
        <Avatar
          name={card.display_name}
          url={card.avatar_url}
          className="size-16 border-2 border-primary-foreground/40 text-lg"
        />
        <div className="grid min-w-0 gap-1">
          <p className="truncate text-2xl font-bold leading-tight">{card.display_name}</p>
          <p className="text-sm opacity-80">@{card.slug}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="grid gap-0.5">
          <dt className="text-xs uppercase tracking-wide opacity-70">Socio desde</dt>
          <dd>
            {tenure.since} · <span className="font-semibold">{tenure.tenure}</span>
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs uppercase tracking-wide opacity-70">Plan</dt>
          <dd>{card.plan_name ?? 'Sin plan'}</dd>
        </div>
        {card.next_due_date && (
          <div className="grid gap-0.5">
            <dt className="text-xs uppercase tracking-wide opacity-70">Próximo vencimiento</dt>
            <dd>{formatDate(card.next_due_date)}</dd>
          </div>
        )}
      </dl>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        {/* El semáforo va sobre fondo claro para que sus colores se lean igual que en el resto de la app. */}
        <span className="rounded-full bg-background">
          <AccessBadge status={card.access_status} />
        </span>
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold underline-offset-4 hover:underline">Hacer check-in</summary>
          <p className="mt-2 max-w-64 opacity-90">
            Abrí la cámara del celular y apuntá al QR de la recepción. El código cambia cada 30 segundos.
          </p>
        </details>
      </footer>
    </article>
  );
}
