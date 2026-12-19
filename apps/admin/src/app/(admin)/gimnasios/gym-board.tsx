// Tablero de gimnasios por estado del gimnasio y de su suscripción a GymBrOS (columnas en escritorio, apiladas en el celular). Sin plata: regla §2.7.
import Link from 'next/link';
import { cn } from '@gymbros/ui';
import { AlertIcon } from '@/components/status-icons';
import { ChainLink, GymStatusPill, MembersMeter, PlanChip, SubscriptionPill } from './gym-pills';

export type Row = {
  gym_id: string;
  name: string;
  slug: string;
  status: string;
  plan_code: string;
  saas_status: string;
  active_members: number;
  max_active_members: number | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  owner_count: number;
  /** La cadena del gimnasio (null si no está en ninguna). */
  chain_id: string | null;
  chain_name: string | null;
};

/** Dueño de la fila: nombre y email (el más antiguo si hay varios). Lo usan la tabla, el tablero y las filas del celular. */
export function Owner({ row }: { row: Row }) {
  if (!row.owner_email && !row.owner_name)
    return <span className="text-sm text-muted-foreground">Sin dueño activo</span>;
  return (
    <span className="grid min-w-0 text-sm">
      <span className="break-words font-semibold">
        {row.owner_name?.trim() || 'Sin nombre'}
        {row.owner_count > 1 && <span className="font-normal text-muted-foreground"> y {row.owner_count - 1} más</span>}
      </span>
      {row.owner_email && <span className="text-muted-foreground [overflow-wrap:anywhere]">{row.owner_email}</span>}
    </span>
  );
}

/** Socios activos contra el límite: lo usan la tabla, el tablero y las filas del celular. */
export function Members({ row, className, end = false }: { row: Row; className?: string; end?: boolean }) {
  const limit = row.max_active_members;
  const near = limit ? row.active_members / limit >= 0.9 : false;
  return (
    <div className={cn('grid gap-1.5', className)}>
      <span className={cn('flex items-center gap-1', end && 'justify-end')}>
        {near && (
          <>
            <AlertIcon className="size-3.5 text-warning" />
            <span className="sr-only">Al 90% del límite o más:</span>
          </>
        )}
        <span className="font-bold">{row.active_members}</span>
        <span className="text-muted-foreground">{limit ? `de ${limit}` : 'sin límite'}</span>
      </span>
      <MembersMeter active={row.active_members} limit={limit} />
    </div>
  );
}

/** Celular: un solo contenedor con filas divididas (lista y columnas del tablero). Toda la fila lleva a la ficha. */
export function GymRows({
  rows,
  planName,
  label,
  className,
}: {
  rows: Row[];
  planName: Map<string, string>;
  label?: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={cn('divide-y overflow-hidden rounded-2xl border bg-card', className)}>
      {rows.map((row) => (
        <li
          key={row.gym_id}
          className={cn(
            'relative flex min-h-16 items-center gap-3 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring hover:bg-muted',
            // Misma regla que la columna "Con problemas de pago": la fila se tiñe (el estado va escrito en la píldora).
            columnOf(row) === PROBLEMS && 'bg-destructive/5',
          )}
        >
          <span
            aria-hidden
            className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold uppercase text-accent-foreground"
          >
            {row.name.charAt(0)}
          </span>
          <div className="grid min-w-0 flex-1 gap-1.5">
            <div className="grid min-w-0 gap-0.5">
              {/* El link se estira a toda la fila: más fácil de tocar y un solo tab por gimnasio. */}
              <Link
                href={`/gimnasios/${row.gym_id}`}
                className="break-words font-semibold leading-tight after:absolute after:inset-0 focus-visible:outline-none"
              >
                {row.name}
              </Link>
              {row.slug && <span className="truncate text-xs text-muted-foreground">@{row.slug}</span>}
            </div>
            <Owner row={row} />
            <div className="flex flex-wrap items-center gap-1.5">
              <PlanChip>{planName.get(row.plan_code) ?? row.plan_code}</PlanChip>
              <SubscriptionPill status={row.saas_status} />
              {row.status !== 'active' && <GymStatusPill status={row.status} />}
              <ChainLink row={row} />
            </div>
          </div>
          <div className="w-20 shrink-0 text-xs tabular-nums">
            <span className="sr-only">Socios activos:</span>
            <Members row={row} end />
          </div>
        </li>
      ))}
    </ul>
  );
}

// Los cinco valores del check de gym_saas_subscriptions.status, en cuatro columnas.
// past_due no lo guarda nadie: admin_list_gyms lo calcula cuando un gimnasio activo tiene una factura de GymBrOS vencida.
const COLUMNS = [
  {
    title: 'En prueba',
    hint: 'Usan GymBrOS sin pagar todavía',
    statuses: ['trialing'],
    dot: 'border border-brand bg-accent',
  },
  { title: 'Pagando', hint: 'Suscripción al día', statuses: ['active'], dot: 'bg-success' },
  {
    title: 'Con problemas de pago',
    hint: 'Con una factura vencida o suspendidos: conviene llamar',
    statuses: ['past_due', 'suspended'],
    dot: 'bg-warning',
  },
  {
    title: 'Se fueron',
    hint: 'Cancelaron la suscripción o cerraron el gimnasio',
    statuses: ['cancelled'],
    dot: 'bg-muted-foreground',
  },
];
const PROBLEMS = 2;
const GONE = 3;

// Cerrar o suspender cambia solo el estado del gimnasio (la suscripción queda igual): ese manda primero.
// Un estado desconocido cae en "Con problemas de pago" para que nunca desaparezca del tablero.
export function columnOf(row: Row) {
  if (row.status === 'closed') return GONE;
  if (row.status === 'suspended') return PROBLEMS;
  const i = COLUMNS.findIndex((column) => column.statuses.includes(row.saas_status));
  return i === -1 ? PROBLEMS : i;
}

export function GymBoard({ rows, planName }: { rows: Row[]; planName: Map<string, string> }) {
  return (
    <div className="grid items-start gap-6 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
      {COLUMNS.map((column, i) => {
        const items = rows.filter((row) => columnOf(row) === i);
        return (
          <section
            key={column.title}
            aria-labelledby={`col-${i}`}
            // En el celular cada columna es una sección suelta; desde md, la columna con fondo.
            className="grid gap-2 md:gap-2.5 md:rounded-2xl md:border md:bg-muted md:p-3"
          >
            <div className="grid gap-0.5 px-1">
              <h2
                id={`col-${i}`}
                className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground md:text-sm md:font-bold md:normal-case md:tracking-normal md:text-foreground"
              >
                <span aria-hidden className={cn('size-2.5 rounded-[3px]', column.dot)} />
                {column.title}
                <span className="ml-auto rounded-full border bg-card px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                  {items.length}
                  <span className="sr-only"> gimnasios</span>
                </span>
              </h2>
              <p className="text-xs text-muted-foreground">{column.hint}</p>
            </div>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
                Ninguno en esta página
              </p>
            ) : (
              <>
                <GymRows rows={items} planName={planName} className="md:hidden" />
                <ul className="hidden gap-2.5 md:grid">
                  {items.map((row) => (
                    <li
                      key={row.gym_id}
                      className="relative grid gap-2.5 rounded-xl border bg-card p-3.5 transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-secondary"
                    >
                      <div className="grid min-w-0 gap-0.5">
                        {/* El link se estira a toda la tarjeta: más fácil de tocar y un solo tab por gimnasio. */}
                        <Link
                          href={`/gimnasios/${row.gym_id}`}
                          className="break-words text-sm font-bold after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
                        >
                          {row.name}
                        </Link>
                        {row.slug && <span className="text-xs text-muted-foreground">@{row.slug}</span>}
                      </div>
                      <Owner row={row} />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <PlanChip>{planName.get(row.plan_code) ?? row.plan_code}</PlanChip>
                        <SubscriptionPill status={row.saas_status} />
                        {/* Solo si no está activo: explica por qué está en "Con problemas de pago" o "Se fueron". */}
                        {row.status !== 'active' && <GymStatusPill status={row.status} />}
                        <ChainLink row={row} />
                      </div>
                      <div className="grid gap-1 border-t pt-2.5 text-xs tabular-nums">
                        <span className="text-muted-foreground">Socios activos</span>
                        <Members row={row} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
