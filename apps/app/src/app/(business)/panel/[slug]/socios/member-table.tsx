import Link from 'next/link';
import { formatDate, formatMemberNumber, formatMoney, gymToday } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import type { MemberRow } from '@/server/member-search';

const hasDebt = (row: MemberRow) => !!row.balance_due && Number(row.balance_due) > 0;
// Encabezado en mayúsculas chicas y celdas más aireadas, solo en la tabla de escritorio.
const th = 'h-auto bg-muted px-3.5 py-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground';
const td = 'px-3.5 py-3';

/**
 * Sin 'use client': la usan la página (servidor) y el buscador (cliente).
 * En el celular, una tarjeta con filas divididas; desde lg, la tabla con encabezado en mayúsculas chicas. `href` decide a dónde lleva cada socio
 * (la ficha, o Cobrar cuando el buscador se usa para elegir).
 */
export function MemberTable({
  rows,
  avatars,
  href,
}: {
  rows: MemberRow[];
  avatars: Record<string, string>;
  href: (memberId: string) => string;
}) {
  return (
    <>
      {/* Una sola tarjeta con filas divididas; el foco va hacia adentro porque el overflow-hidden taparía un anillo de afuera. */}
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card text-card-foreground lg:hidden">
        {rows.map((row) => (
          // Mismo fondo rojo suave que la tabla de escritorio: ayuda visual, el estado igual se lee con ícono y texto.
          <li key={row.gym_member_id} className={row.access_status === 'red' ? 'bg-destructive/5' : undefined}>
            <Link
              href={href(row.gym_member_id)}
              className="grid min-h-16 grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Avatar className="row-span-2" name={row.display_name} url={avatars[row.gym_member_id]} />
              <span className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="wrap-anywhere font-semibold">{row.display_name}</span>
                <span className="font-mono text-xs text-muted-foreground">{formatMemberNumber(row.member_number)}</span>
              </span>
              <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <AccessBadge status={row.access_status} />
                {/* Solo lo vencido, como Morosos. El entrenador recibe balance_due en null: no ve la deuda. */}
                {hasDebt(row) && (
                  <span className="text-sm wrap-anywhere font-semibold tabular-nums">
                    <span className="sr-only">Deuda vencida: </span>
                    {formatMoney(row.balance_due!)}
                  </span>
                )}
              </span>
              <span className="col-start-2 hidden flex-wrap gap-x-3 text-xs text-muted-foreground md:flex">
                {row.linked && <span>Tiene app</span>}
                {row.phone_hint && <span>Tel. •••• {row.phone_hint}</span>}
                <span>
                  Último ingreso: {row.last_checkin_at ? formatDate(gymToday(new Date(row.last_checkin_at))) : '—'}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* El anillo va en el marco: el overflow-hidden de las esquinas taparía el foco del contenedor que se desliza. */}
      <div className="hidden overflow-hidden rounded-2xl border bg-card text-card-foreground has-[[data-slot=table-container]:focus-visible]:ring-2 has-[[data-slot=table-container]:focus-visible]:ring-ring lg:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={th}>Socio</TableHead>
              <TableHead className={th}>Acceso</TableHead>
              <TableHead className={th}>Teléfono</TableHead>
              <TableHead className={`${th} text-right`}>Deuda vencida</TableHead>
              <TableHead className={th}>Último ingreso</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              // Fondo rojo suave en las vencidas como ayuda visual: el estado igual se lee con ícono y texto en Acceso.
              <TableRow
                key={row.gym_member_id}
                className={row.access_status === 'red' ? 'bg-destructive/5' : undefined}
              >
                <TableCell className={td}>
                  <span className="flex items-center gap-3">
                    <Avatar name={row.display_name} url={avatars[row.gym_member_id]} className="size-9 text-xs" />
                    <Link
                      href={href(row.gym_member_id)}
                      className="grid min-h-11 content-center gap-0.5 rounded-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {row.display_name}
                      <span className="text-xs text-muted-foreground">
                        <span className="font-mono">{formatMemberNumber(row.member_number)}</span>
                        {row.linked && <span> · tiene app</span>}
                      </span>
                    </Link>
                  </span>
                </TableCell>
                <TableCell className={td}>
                  <AccessBadge status={row.access_status} />
                </TableCell>
                <TableCell className={`${td} tabular-nums text-muted-foreground`}>
                  {row.phone_hint ? `•••• ${row.phone_hint}` : '—'}
                </TableCell>
                <TableCell
                  className={`${td} text-right tabular-nums ${hasDebt(row) ? 'font-semibold' : 'text-muted-foreground'}`}
                >
                  {hasDebt(row) ? formatMoney(row.balance_due!) : '—'}
                </TableCell>
                <TableCell className={`${td} text-muted-foreground`}>
                  {row.last_checkin_at ? formatDate(gymToday(new Date(row.last_checkin_at))) : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
