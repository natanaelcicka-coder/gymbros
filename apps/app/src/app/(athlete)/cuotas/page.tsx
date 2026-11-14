import type { Metadata } from 'next';
import Link from 'next/link';
import { XCircle } from 'lucide-react';
import { formatDate, formatMoney, gymToday, invoiceStatusLabel } from '@gymbros/core';
import { GymBar } from '@/components/gym-bar';
import { getActiveGym } from '@/server/active-gym';

export const metadata: Metadata = { title: 'Mis cuotas' };

export default async function InvoicesPage() {
  const { gyms, active } = await getActiveGym();
  // El gimnasio activo primero: es el que la persona vino a mirar.
  const ordered = active ? [active, ...gyms.filter((gym) => gym.gym_id !== active.gym_id)] : gyms;
  const today = gymToday();

  return (
    <>
      {active && <GymBar gyms={gyms} active={active} next="/cuotas" />}
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
        <div className="grid gap-1">
          <Link className="flex min-h-11 w-fit items-center text-sm underline" href="/inicio">
            ← Inicio
          </Link>
          <h1 className="text-2xl font-semibold">Mis cuotas</h1>
        </div>

        {ordered.every((gym) => gym.invoices.length === 0) ? (
          <p className="text-sm text-muted-foreground">Todavía no tenés cuotas.</p>
        ) : (
          ordered.map((gym) => (
            <section key={gym.gym_member_id} aria-labelledby={`cuotas-${gym.gym_member_id}`} className="grid gap-2">
              <h2 id={`cuotas-${gym.gym_member_id}`} className="text-lg font-semibold">
                {gym.gym_name}
              </h2>
              {gym.invoices.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no tenés cuotas en este gimnasio.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {[...gym.invoices]
                    .sort((a, b) => (a.due_date < b.due_date ? 1 : -1))
                    .map((invoice) => {
                      const unpaid = invoice.status === 'open' || invoice.status === 'partial';
                      // Fechas ISO (aaaa-mm-dd) en la zona del gimnasio: se comparan como texto.
                      const overdue = unpaid && invoice.due_date < today;
                      return (
                        <li key={invoice.invoice_id} className="rounded-lg border p-3">
                          {overdue ? 'Venció el' : unpaid ? 'Vence el' : 'Vencimiento:'} {formatDate(invoice.due_date)}{' '}
                          · <span className="whitespace-nowrap">{formatMoney(invoice.amount)}</span>{' '}
                          {/* Misma regla que /g/[slug]: el saldo solo cuando no es ni cero ni el monto entero. */}
                          {Number(invoice.balance) > 0 && Number(invoice.balance) !== Number(invoice.amount) && (
                            <span className="whitespace-nowrap text-muted-foreground">
                              · saldo {formatMoney(invoice.balance)}{' '}
                            </span>
                          )}
                          {overdue ? (
                            // Nunca solo color: ícono + texto (AGENTS.md §3).
                            <span className="inline-flex items-center gap-1 whitespace-nowrap align-middle font-semibold text-destructive">
                              <XCircle aria-hidden className="size-4" />
                              Vencida
                            </span>
                          ) : (
                            <span className="text-muted-foreground">({invoiceStatusLabel(invoice.status)})</span>
                          )}
                        </li>
                      );
                    })}
                </ul>
              )}
            </section>
          ))
        )}
      </main>
    </>
  );
}
