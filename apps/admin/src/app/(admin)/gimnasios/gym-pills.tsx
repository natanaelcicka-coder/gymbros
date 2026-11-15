// Píldoras de la lista y de la ficha de un gimnasio: siempre ícono + texto, nunca solo color.
import Link from 'next/link';
import { rowLinkClass, StatusPill, type Tone } from '@/components/admin-ui';
import { ClockIcon, NetworkIcon } from '@/components/status-icons';
import { SUBSCRIPTION_LABEL } from '@/lib/saas';

const GYM_STATUS: Record<string, { tone: Tone; label: string }> = {
  active: { tone: 'success', label: 'Activo' },
  suspended: { tone: 'warning', label: 'Suspendido' },
  closed: { tone: 'neutral', label: 'Cerrado' },
};

const SUBSCRIPTION_TONE: Record<string, Tone> = {
  active: 'success',
  past_due: 'warning',
  suspended: 'danger',
  cancelled: 'neutral',
};

export function GymStatusPill({ status }: { status: string }) {
  const s = GYM_STATUS[status] ?? { tone: 'neutral' as const, label: status };
  return <StatusPill tone={s.tone}>{s.label}</StatusPill>;
}

export function SubscriptionPill({ status }: { status: string }) {
  const label = SUBSCRIPTION_LABEL[status] ?? status;
  const text = label.charAt(0).toUpperCase() + label.slice(1);
  // La prueba no es un problema ni una pausa: va con reloj sobre el tinte lima (texto negro).
  if (status === 'trialing')
    return (
      <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border border-brand bg-accent px-2.5 py-0.5 text-xs font-semibold text-foreground">
        <ClockIcon className="size-3.5" />
        {text}
      </span>
    );
  return <StatusPill tone={SUBSCRIPTION_TONE[status] ?? 'neutral'}>{text}</StatusPill>;
}

/** Celda de un gimnasio en cualquier tabla: el nombre lleva a la ficha y el @usuario va abajo. */
export function GymCell({ id, name, slug }: { id: string; name: string; slug?: string | null }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <Link className={rowLinkClass} href={`/gimnasios/${id}`}>
        {name}
      </Link>
      {slug && <span className="text-xs text-muted-foreground">@{slug}</span>}
    </div>
  );
}

/** El plan como etiqueta de marca: negro con texto lima. */
export function PlanChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex w-fit items-center whitespace-nowrap rounded-full bg-[#0b0b0b] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-brand">
      {children}
    </span>
  );
}

/** Socios activos contra el límite del plan, con una barra chica (decorativa: el número va escrito). */
export function MembersMeter({
  active,
  limit,
  dark = false,
}: {
  active: number;
  limit: number | null;
  dark?: boolean;
}) {
  if (!limit) return null;
  const ratio = active / limit;
  const fill = ratio > 1 ? 'bg-destructive' : ratio >= 0.9 ? 'bg-warning' : 'bg-brand';
  return (
    <div aria-hidden className={`h-1.5 w-full rounded-full ${dark ? 'bg-white/15' : 'bg-secondary'}`}>
      <div className={`h-1.5 rounded-full ${fill}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
    </div>
  );
}

/** "Cadena: X" con link a la ficha de la cadena. relative z-10: queda arriba del link estirado de las filas. */
export function ChainLink({ row }: { row: { chain_id: string | null; chain_name: string | null } }) {
  if (!row.chain_id) return null;
  return (
    <Link
      href={`/cadenas/${row.chain_id}`}
      className="relative z-10 inline-flex w-fit min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-xs font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <NetworkIcon className="size-3.5" />
      <span className="break-words">Cadena: {row.chain_name}</span>
    </Link>
  );
}
