import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';
import { formatDate, formatMoney } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { CopyNotice } from './copy-notice';

export const metadata: Metadata = { title: 'Morosos' };

type Debtor = {
  gym_member_id: string;
  display_name: string;
  phone_hint: string | null;
  overdue_total: string;
  oldest_due_date: string;
  days_overdue: number;
};

type Debtors = { overdue_total: string; members: number; items: Debtor[] };

const DEFAULT_INSTRUCTIONS = 'Podés pagar en la recepción.';

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export default async function DebtorsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_debtors', { p_gym_id: gym.gym_id });
  const debtors = (data as unknown as Debtors | null) ?? { overdue_total: '0', members: 0, items: [] };

  const { data: info } = await supabase
    .from('gyms')
    .select('name, payment_instructions')
    .eq('id', gym.gym_id)
    .maybeSingle();
  const gymName = info?.name ?? gym.gym_name;
  const instructions = info?.payment_instructions?.trim() || DEFAULT_INSTRUCTIONS;

  const notice = (debtor: Debtor) =>
    `Hola ${debtor.display_name}, te escribimos de ${gymName}. Tenés la cuota vencida desde el ${formatDate(debtor.oldest_due_date)}. ${instructions} ¡Gracias!`;

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">Morosos</h1>
        {/* En el celular el resumen lo da la tarjeta "Total vencido". */}
        <p className="text-sm text-muted-foreground max-md:hidden">
          {debtors.members === 0
            ? 'Socios con cuotas vencidas.'
            : `${debtors.members} ${debtors.members === 1 ? 'socio' : 'socios'} · ${formatMoney(debtors.overdue_total)} en cuotas vencidas`}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer la lista. Probá de nuevo.
        </p>
      ) : (
        <section
          aria-labelledby="morosos-total"
          className="rounded-2xl border bg-card p-5 text-card-foreground md:hidden"
        >
          <h2 id="morosos-total" className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <TriangleAlert aria-hidden className="size-4" />
            Total vencido
          </h2>
          <p
            className={`mt-3 text-3xl font-black tabular-nums tracking-tight ${debtors.members > 0 ? 'text-destructive' : ''}`}
          >
            {formatMoney(debtors.overdue_total)}
          </p>
          <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
            {debtors.members === 0
              ? 'Nadie debe cuotas'
              : `${debtors.members} ${debtors.members === 1 ? 'socio debe' : 'socios deben'}`}
          </p>
        </section>
      )}

      {!error &&
        (debtors.items.length === 0 ? (
          // En el celular ya lo dice el pie de la tarjeta.
          <p className="text-sm text-muted-foreground max-md:hidden">No hay cuotas vencidas.</p>
        ) : (
          <>
            {/* En el celular, una lista; el teléfono no se muestra: sigue en la ficha, detrás del "ver completo" auditado. */}
            <ul
              aria-label="Socios con cuotas vencidas"
              className="divide-y overflow-hidden rounded-2xl border bg-card md:hidden"
            >
              {debtors.items.map((debtor) => (
                <li key={debtor.gym_member_id} className="grid gap-3 bg-destructive/5 px-4 py-3 text-card-foreground">
                  <div className="flex items-center gap-3">
                    {/* Avatar y nombre dentro del link: toque de 44 px y la fila se lee como tocable. */}
                    <Link
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      href={`/panel/${slug}/socios/${debtor.gym_member_id}`}
                    >
                      <span
                        aria-hidden
                        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold"
                      >
                        {initials(debtor.display_name)}
                      </span>
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate font-semibold">{debtor.display_name}</span>
                        <span className="text-xs text-muted-foreground">
                          Vencida desde el {formatDate(debtor.oldest_due_date)} ({debtor.days_overdue}{' '}
                          {debtor.days_overdue === 1 ? 'día' : 'días'})
                        </span>
                      </span>
                    </Link>
                    <span className="whitespace-nowrap font-bold tabular-nums text-destructive">
                      <span className="sr-only">Debe </span>
                      {formatMoney(debtor.overdue_total)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <CopyNotice text={notice(debtor)} />
                    <Link
                      className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand px-3 text-sm font-bold text-brand-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      href={`/panel/${slug}/cobros/registrar?socio=${debtor.gym_member_id}`}
                    >
                      Cobrar<span className="sr-only"> a {debtor.display_name}</span>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Socio</TableHead>
                    <TableHead>Deuda</TableHead>
                    <TableHead>Vencida desde</TableHead>
                    <TableHead>Teléfono</TableHead>
                    <TableHead>Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {debtors.items.map((debtor) => (
                    <TableRow key={debtor.gym_member_id}>
                      <TableCell>
                        <Link className="underline" href={`/panel/${slug}/socios/${debtor.gym_member_id}`}>
                          {debtor.display_name}
                        </Link>
                      </TableCell>
                      <TableCell>{formatMoney(debtor.overdue_total)}</TableCell>
                      <TableCell>
                        {formatDate(debtor.oldest_due_date)}{' '}
                        <span className="text-xs text-muted-foreground">
                          ({debtor.days_overdue} {debtor.days_overdue === 1 ? 'día' : 'días'})
                        </span>
                      </TableCell>
                      <TableCell>{debtor.phone_hint ? `•••• ${debtor.phone_hint}` : '—'}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <CopyNotice text={notice(debtor)} />
                          <Link
                            className="rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground"
                            href={`/panel/${slug}/cobros/registrar?socio=${debtor.gym_member_id}`}
                          >
                            Cobrar<span className="sr-only"> a {debtor.display_name}</span>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ))}
    </div>
  );
}
