import Link from 'next/link';
import { formatDate, formatMemberNumber, formatMoney, gymToday } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import type { MemberRow } from '@/server/member-search';

/** Sin 'use client': la usan la página (servidor) y el buscador (cliente). */
export function MemberTable({
  base,
  rows,
  avatars,
}: {
  base: string;
  rows: MemberRow[];
  avatars: Record<string, string>;
}) {
  return (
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
            <TableCell className="font-mono text-muted-foreground">{formatMemberNumber(row.member_number)}</TableCell>
            <TableCell>
              <span className="inline-flex items-center gap-2">
                <Avatar name={row.display_name} url={avatars[row.gym_member_id]} className="size-8 text-xs" />
                <Link className="underline" href={`${base}/${row.gym_member_id}`}>
                  {row.display_name}
                </Link>
              </span>
              {row.linked && <span className="ml-2 text-xs text-muted-foreground">tiene app</span>}
            </TableCell>
            <TableCell>
              <AccessBadge status={row.access_status} />
            </TableCell>
            <TableCell>{row.phone_hint ? `•••• ${row.phone_hint}` : '—'}</TableCell>
            <TableCell>{row.balance_due && Number(row.balance_due) > 0 ? formatMoney(row.balance_due) : '—'}</TableCell>
            <TableCell>{row.last_checkin_at ? formatDate(gymToday(new Date(row.last_checkin_at))) : '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
