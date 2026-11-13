import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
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
        <h1 className="text-2xl font-semibold">Morosos</h1>
        <p className="text-sm text-muted-foreground">
          {debtors.members === 0
            ? 'Socios con cuotas vencidas.'
            : `${debtors.members} ${debtors.members === 1 ? 'socio' : 'socios'} · ${formatMoney(debtors.overdue_total)} en cuotas vencidas`}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer la lista. Probá de nuevo.
        </p>
      ) : debtors.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay cuotas vencidas.</p>
      ) : (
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
                      Cobrar
                    </Link>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
