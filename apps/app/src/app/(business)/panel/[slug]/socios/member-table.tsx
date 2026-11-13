import Link from 'next/link';
import { formatDate, formatMemberNumber, formatMoney, gymToday } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import type { MemberRow } from '@/server/member-search';

const hasDebt = (row: MemberRow) => !!row.balance_due && Number(row.balance_due) > 0;

/**
 * Sin 'use client': la usan la página (servidor) y el buscador (cliente).
 * En el celular, filas tarjeta; desde md, la tabla de siempre. `href` decide a dónde lleva cada socio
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
      <ul className="grid gap-2 md:hidden">
        {rows.map((row) => (
          <li key={row.gym_member_id}>
            <Link
              href={href(row.gym_member_id)}
              className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-3 py-2 text-card-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Avatar name={row.display_name} url={avatars[row.gym_member_id]} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate font-semibold">{row.display_name}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatMemberNumber(row.member_number)}
                  </span>
                  <AccessBadge status={row.access_status} />
                </span>
              </span>
              {/* El entrenador recibe balance_due en null: no ve la deuda, igual que en la tabla. */}
              {hasDebt(row) && (
                <span className="whitespace-nowrap text-sm font-semibold">
                  <span className="sr-only">Deuda: </span>
                  {formatMoney(row.balance_due!)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>N°</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Acceso</TableHead>
              <TableHead>Teléfono</TableHead>
              <TableHead>Deuda</TableHead>
              <TableHead>Último ingreso</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.gym_member_id}>
                <TableCell className="font-mono text-muted-foreground">
                  {formatMemberNumber(row.member_number)}
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-2">
                    <Avatar name={row.display_name} url={avatars[row.gym_member_id]} className="size-8 text-xs" />
                    <Link className="underline" href={href(row.gym_member_id)}>
                      {row.display_name}
                    </Link>
                  </span>
                  {row.linked && <span className="ml-2 text-xs text-muted-foreground">tiene app</span>}
                </TableCell>
                <TableCell>
                  <AccessBadge status={row.access_status} />
                </TableCell>
                <TableCell>{row.phone_hint ? `•••• ${row.phone_hint}` : '—'}</TableCell>
                <TableCell>{hasDebt(row) ? formatMoney(row.balance_due!) : '—'}</TableCell>
                <TableCell>{row.last_checkin_at ? formatDate(gymToday(new Date(row.last_checkin_at))) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
