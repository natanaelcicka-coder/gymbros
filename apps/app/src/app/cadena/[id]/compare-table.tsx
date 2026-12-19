'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, EyeOff } from 'lucide-react';
import { formatMoney } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';

export type CompareRow = {
  gym_id: string;
  name: string;
  slug: string;
  money_shared: boolean;
  active_members: number;
  new_members: number;
  ended_memberships: number;
  checkins: number;
  overdue_members: number;
  collected: string | null;
  pending_total: string | null;
  overdue_total: string | null;
};

type Key = Exclude<keyof CompareRow, 'gym_id' | 'slug' | 'money_shared'>;

const COLUMNS: { key: Key; label: string; money?: true }[] = [
  { key: 'name', label: 'Gimnasio' },
  { key: 'active_members', label: 'Socios activos' },
  { key: 'new_members', label: 'Altas' },
  { key: 'ended_memberships', label: 'Bajas' },
  { key: 'checkins', label: 'Asistencias' },
  { key: 'overdue_members', label: 'Socios que deben' },
  { key: 'collected', label: 'Cobrado', money: true },
  { key: 'pending_total', label: 'Pendiente', money: true },
  { key: 'overdue_total', label: 'Vencido', money: true },
];

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function NotShared() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <EyeOff aria-hidden className="size-3.5" />
      No compartido
    </span>
  );
}

function Value({ row, column }: { row: CompareRow; column: (typeof COLUMNS)[number] }) {
  const value = row[column.key];
  if (column.money) return value === null ? <NotShared /> : <>{formatMoney(String(value))}</>;
  return <>{value}</>;
}

/** Comparativo por gimnasio, ordenable. myGyms: los que son del equipo de la persona (el nombre lleva a su panel). */
export function CompareTable({ rows, myGyms }: { rows: CompareRow[]; myGyms: string[] }) {
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: 'name', desc: false });

  const sorted = [...rows].sort((a, b) => {
    if (sort.key === 'name') return a.name.localeCompare(b.name, 'es') * (sort.desc ? -1 : 1);
    const x = a[sort.key];
    const y = b[sort.key];
    // "No compartido" siempre al final, en los dos sentidos.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    // atajo: el monto se pasa a número solo para ordenar las filas (presentación, no cuentas de plata).
    return (Number(x) - Number(y)) * (sort.desc ? -1 : 1);
  });

  const toggle = (key: Key) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' }));

  const name = (row: CompareRow) =>
    myGyms.includes(row.slug) ? (
      <Link href={`/panel/${row.slug}`} className={`font-semibold underline-offset-4 hover:underline ${focusRing}`}>
        {row.name}
      </Link>
    ) : (
      <span className="font-semibold">{row.name}</span>
    );

  return (
    <>
      {/* En el celular: el orden con un select y una tarjeta apilada por gimnasio. */}
      <div className="grid gap-3 md:hidden">
        <label className="grid min-w-0 gap-1.5 text-sm">
          Ordenar por
          <select
            value={`${sort.key}:${sort.desc ? 'desc' : 'asc'}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(':') as [Key, string];
              setSort({ key, desc: dir === 'desc' });
            }}
            className="h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base"
          >
            {/* Las dos direcciones: el orden es el mismo estado que el de la tabla del escritorio. */}
            {COLUMNS.flatMap((c) =>
              c.key === 'name'
                ? [
                    { value: 'name:asc', label: 'Nombre (A-Z)' },
                    { value: 'name:desc', label: 'Nombre (Z-A)' },
                  ]
                : [
                    { value: `${c.key}:desc`, label: `${c.label} (de mayor a menor)` },
                    { value: `${c.key}:asc`, label: `${c.label} (de menor a mayor)` },
                  ],
            ).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <ul aria-label="Gimnasios de la cadena" className="divide-y overflow-hidden rounded-2xl border bg-card">
          {sorted.map((row) => (
            <li key={row.gym_id} className="grid gap-2 px-4 py-3 text-sm">
              <p className="break-words">{name(row)}</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                {COLUMNS.slice(1).map((column) => (
                  // flex-wrap: si el valor no entra al lado de la etiqueta (p. ej. "No compartido") baja de renglón.
                  <div key={column.key} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
                    <dt className="text-xs text-muted-foreground">{column.label}</dt>
                    <dd className="ml-auto whitespace-nowrap font-semibold tabular-nums">
                      <Value row={row} column={column} />
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>

      <div className="hidden overflow-hidden rounded-2xl border bg-card md:block">
        <Table>
          <caption className="sr-only">Comparativo por gimnasio. Tocá un encabezado para ordenar.</caption>
          <TableHeader>
            <TableRow>
              {COLUMNS.map((column) => {
                const active = sort.key === column.key;
                const Icon = !active ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
                return (
                  <TableHead
                    key={column.key}
                    aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                    className={column.key === 'name' ? 'px-4' : 'text-right'}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(column.key)}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-md ${active ? 'font-bold text-foreground' : ''} ${focusRing}`}
                    >
                      {column.label}
                      <Icon aria-hidden className="size-3.5" />
                    </button>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((row) => (
              <TableRow key={row.gym_id}>
                {COLUMNS.map((column) =>
                  column.key === 'name' ? (
                    <TableCell key={column.key} className="max-w-64 whitespace-normal px-4 break-words">
                      {name(row)}
                    </TableCell>
                  ) : (
                    <TableCell key={column.key} className="text-right tabular-nums">
                      <Value row={row} column={column} />
                    </TableCell>
                  ),
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
