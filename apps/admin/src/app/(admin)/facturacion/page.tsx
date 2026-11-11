import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatMoney } from '@gymbros/core';
import { requirePlatformStaff } from '@/server/guard';
import { InvoiceActions, IssueInvoice } from './billing-forms';

export const metadata: Metadata = { title: 'Facturación' };

type Invoice = {
  invoice_id: string;
  gym_id: string;
  gym_name: string;
  period_start: string;
  period_end: string;
  due_date: string;
  amount: string;
  paid: string;
  balance: string;
  status: string;
  arca_cae: string | null;
};

const STATUS: Record<string, string> = {
  open: 'Abierta',
  partial: 'Parcial',
  paid: 'Pagada',
  void: 'Anulada',
};

const FILTERS = [
  { id: '', label: 'Todas' },
  { id: 'open', label: 'Abiertas' },
  { id: 'partial', label: 'Parciales' },
  { id: 'paid', label: 'Pagadas' },
  { id: 'void', label: 'Anuladas' },
];

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; vencidas?: string }>;
}) {
  const { estado = '', vencidas = '' } = await searchParams;
  const { supabase, platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'finance';

  const [invoicesResult, gymsResult] = await Promise.all([
    supabase.rpc('admin_list_saas_invoices', {
      p_status: (estado || null) as unknown as string,
      p_overdue: vencidas === '1',
      // atajo: las 200 más nuevas (el CSV trae todas); paginar cuando haga falta ver más atrás en pantalla.
      p_limit: 200,
    }),
    // atajo: el desplegable muestra hasta 200 gimnasios, el tope de la RPC; pasado eso, cambiarlo por un buscador.
    supabase.rpc('admin_list_gyms', { p_limit: 200 }),
  ]);

  const invoices = (invoicesResult.data as unknown as Invoice[] | null) ?? [];
  const gyms = (gymsResult.data as unknown as { gym_id: string; name: string }[] | null) ?? [];
  const base = '/facturacion';
  const withQuery = (next: Record<string, string>) => {
    const params = new URLSearchParams({ ...(estado ? { estado } : {}), ...(vencidas ? { vencidas } : {}), ...next });
    return `${base}${params.size ? `?${params.toString()}` : ''}`;
  };
  const exportQuery = new URLSearchParams({
    ...(estado ? { estado } : {}),
    ...(vencidas ? { vencidas } : {}),
  });

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Facturación</h1>
        <p className="text-sm text-muted-foreground">
          Lo que GymBrOS le factura a cada gimnasio. No incluye los cobros a socios.
        </p>
      </div>

      {canEdit && <IssueInvoice gyms={gyms} />}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {FILTERS.map((filter) => (
          <Link
            key={filter.id || 'todas'}
            href={withQuery({ estado: filter.id })}
            className={`rounded-md border px-2.5 py-1 ${estado === filter.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
          >
            {filter.label}
          </Link>
        ))}
        <Link
          href={withQuery({ vencidas: vencidas === '1' ? '' : '1' })}
          className={`rounded-md border px-2.5 py-1 ${vencidas === '1' ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
        >
          Vencidas
        </Link>
        <Link
          className="ml-auto underline"
          href={`${base}/exportar${exportQuery.size ? `?${exportQuery.toString()}` : ''}`}
        >
          Exportar CSV
        </Link>
      </div>

      {invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay facturas con ese filtro.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">Gimnasio</th>
                <th className="p-2">Período</th>
                <th className="p-2">Vence</th>
                <th className="p-2">Monto</th>
                <th className="p-2">Pagado</th>
                <th className="p-2">Saldo</th>
                <th className="p-2">Estado</th>
                <th className="p-2">CAE</th>
                <th className="p-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.invoice_id} className="border-b align-top">
                  <td className="p-2">
                    <Link className="underline" href={`/gimnasios/${invoice.gym_id}`}>
                      {invoice.gym_name}
                    </Link>
                  </td>
                  <td className="p-2">
                    {formatDate(invoice.period_start)} – {formatDate(invoice.period_end)}
                  </td>
                  <td className="p-2">{formatDate(invoice.due_date)}</td>
                  <td className="p-2">{formatMoney(invoice.amount)}</td>
                  <td className="p-2">{formatMoney(invoice.paid)}</td>
                  <td className="p-2">{formatMoney(invoice.balance)}</td>
                  <td className="p-2">{STATUS[invoice.status] ?? invoice.status}</td>
                  <td className="p-2">{invoice.arca_cae ?? '—'}</td>
                  <td className="p-2">
                    {canEdit ? (
                      <InvoiceActions invoiceId={invoice.invoice_id} status={invoice.status} />
                    ) : (
                      <span className="text-muted-foreground">solo lectura</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
