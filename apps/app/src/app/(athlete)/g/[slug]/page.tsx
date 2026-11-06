import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, formatMoney } from '@gymbros/core';
import { getMyGyms } from '@/server/athlete';

export const metadata: Metadata = { title: 'Mi gimnasio' };

export default async function GymPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const gyms = await getMyGyms();
  const gym = gyms.find((g) => g.slug === slug);
  if (!gym) notFound();

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
      <div className="grid gap-1">
        <Link className="text-sm underline" href="/inicio">
          ← Inicio
        </Link>
        <h1 className="text-2xl font-semibold">{gym.gym_name}</h1>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Cuotas</h2>
        {gym.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no tenés cuotas.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {gym.invoices.map((invoice) => (
              <li key={invoice.invoice_id} className="flex flex-wrap justify-between gap-2 border-b py-1">
                <span>
                  {formatDate(invoice.period_start)} → {formatDate(invoice.due_date)}
                </span>
                <span>
                  {formatMoney(invoice.amount)}
                  {Number(invoice.balance) > 0 && Number(invoice.balance) !== Number(invoice.amount) && (
                    <span className="ml-2 text-muted-foreground">saldo {formatMoney(invoice.balance)}</span>
                  )}
                  <span className="ml-2 text-muted-foreground">{invoice.status}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Cómo pagar</h2>
        {gym.payment_instructions ? (
          <p className="whitespace-pre-wrap rounded-lg border p-3 text-sm">{gym.payment_instructions}</p>
        ) : (
          <p className="text-sm text-muted-foreground">El gimnasio todavía no cargó cómo se paga.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Los cobros los hace el gimnasio: cuando pagues, la recepción registra el pago y se actualiza acá.
        </p>
      </section>
    </main>
  );
}
