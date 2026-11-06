import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatMoney } from '@gymbros/core';
import { getMyGyms } from '@/server/athlete';

export const metadata: Metadata = { title: 'Mis cuotas' };

export default async function InvoicesPage() {
  const gyms = await getMyGyms();
  const rows = gyms.flatMap((gym) =>
    gym.invoices.map((invoice) => ({ ...invoice, gym_name: gym.gym_name, slug: gym.slug })),
  );
  rows.sort((a, b) => (a.due_date < b.due_date ? 1 : -1));

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
      <div className="grid gap-1">
        <Link className="text-sm underline" href="/inicio">
          ← Inicio
        </Link>
        <h1 className="text-2xl font-semibold">Mis cuotas</h1>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no tenés cuotas.</p>
      ) : (
        <ul className="grid gap-2 text-sm">
          {rows.map((invoice) => (
            <li key={invoice.invoice_id} className="grid gap-1 rounded-lg border p-3">
              <span className="font-medium">{invoice.gym_name}</span>
              <span>
                Vence {formatDate(invoice.due_date)} · {formatMoney(invoice.balance)}{' '}
                <span className="text-muted-foreground">
                  (
                  {invoice.status === 'paid'
                    ? 'pagada'
                    : invoice.status === 'partial'
                      ? 'pago parcial'
                      : invoice.status === 'void'
                        ? 'anulada'
                        : 'abierta'}
                  )
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
