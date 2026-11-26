import type { Metadata } from 'next';
import Link from 'next/link';
import { Ban, CheckCircle2, CircleDashed, Clock, Receipt, XCircle } from 'lucide-react';
import { formatDate, formatMoney, gymToday } from '@gymbros/core';
import { cn } from '@gymbros/ui';
import { GymBar } from '@/components/gym-bar';
import { adjustmentNote } from '@/lib/invoice-text';
import { getActiveGym } from '@/server/active-gym';
import type { AthleteInvoice } from '@/server/athlete';

export const metadata: Metadata = { title: 'Mis cuotas' };

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const monthOf = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

// Nunca solo color: ícono + texto (AGENTS.md §3).
const STATE = {
  overdue: { label: 'Vencida', Icon: XCircle, pill: 'bg-destructive/10 text-destructive', rail: 'bg-destructive' },
  open: { label: 'Por pagar', Icon: Clock, pill: 'bg-accent text-accent-foreground', rail: 'bg-brand' },
  partial: { label: 'Pago parcial', Icon: CircleDashed, pill: 'bg-warning/15 text-warning', rail: 'bg-warning' },
  paid: { label: 'Pagada', Icon: CheckCircle2, pill: 'bg-success/10 text-success', rail: 'bg-success' },
  void: { label: 'Anulada', Icon: Ban, pill: 'bg-muted text-muted-foreground', rail: 'bg-muted-foreground/40' },
} as const;

function stateOf(invoice: AthleteInvoice, today: string): keyof typeof STATE {
  if (invoice.status === 'paid') return 'paid';
  if (invoice.status === 'void') return 'void';
  // Fechas ISO (aaaa-mm-dd) en la zona del gimnasio: se comparan como texto.
  if (invoice.due_date < today) return 'overdue';
  if (invoice.status === 'partial') return 'partial';
  return 'open';
}

export default async function InvoicesPage() {
  const { gyms, active } = await getActiveGym();
  // El gimnasio activo primero: es el que la persona vino a mirar.
  const ordered = active ? [active, ...gyms.filter((gym) => gym.gym_id !== active.gym_id)] : gyms;
  const today = gymToday();

  return (
    <>
      {active && <GymBar gyms={gyms} active={active} next="/cuotas" />}
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-6 md:max-w-2xl lg:max-w-6xl lg:px-6 lg:py-8">
        <div className="grid gap-1">
          <Link className="flex min-h-11 w-fit items-center text-sm underline md:hidden" href="/inicio">
            ← Inicio
          </Link>
          <h1 className="text-2xl font-bold">Mis cuotas</h1>
        </div>

        {ordered.every((gym) => gym.invoices.length === 0) ? (
          <div className="grid justify-items-center gap-3 rounded-3xl border border-dashed p-8 text-center">
            <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-muted">
              <Receipt className="size-6 text-muted-foreground" />
            </span>
            <p className="font-semibold">Todavía no tenés cuotas</p>
            <p className="text-sm text-muted-foreground">
              Cuando tu gimnasio te asigne un plan, acá vas a ver cada cuota con su vencimiento.
            </p>
          </div>
        ) : (
          ordered.map((gym) => {
            const invoices = [...gym.invoices].sort((a, b) => (a.due_date < b.due_date ? 1 : -1));
            const states = invoices.map((invoice) => stateOf(invoice, today));
            const pending = states.filter((s) => s === 'overdue' || s === 'open' || s === 'partial').length;
            const overdue = states.filter((s) => s === 'overdue').length;
            const paid = states.filter((s) => s === 'paid').length;
            // La próxima a pagar: la abierta que vence primero.
            const next = [...invoices]
              .reverse()
              .find((invoice) => invoice.status === 'open' || invoice.status === 'partial');
            return (
              <section key={gym.gym_member_id} aria-labelledby={`cuotas-${gym.gym_member_id}`} className="grid gap-3">
                {gyms.length > 1 && (
                  <h2 id={`cuotas-${gym.gym_member_id}`} className="text-lg font-semibold">
                    {gym.gym_name}
                  </h2>
                )}
                {gyms.length === 1 && (
                  <h2 id={`cuotas-${gym.gym_member_id}`} className="sr-only">
                    {gym.gym_name}
                  </h2>
                )}

                {invoices.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Todavía no tenés cuotas en este gimnasio.</p>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-6">
                    {/* Resumen: lo que importa primero. La plata la suma la base; acá solo se cuentan cuotas. */}
                    <div
                      className={cn(
                        'grid gap-3 rounded-3xl p-5 lg:sticky lg:top-24',
                        overdue > 0 ? 'bg-[#0b0b0b] text-white' : 'bg-brand text-brand-foreground',
                      )}
                    >
                      <p className="text-sm font-semibold uppercase tracking-wider opacity-80">
                        {overdue > 0 ? 'Tenés cuotas vencidas' : pending > 0 ? 'Próxima cuota' : 'Estás al día'}
                      </p>
                      {next ? (
                        <p className="grid">
                          <span className="text-4xl font-black leading-tight tabular-nums">
                            {formatMoney(next.balance)}
                          </span>
                          <span className="text-sm">
                            {next.due_date < today ? 'Venció el' : 'Vence el'} {formatDate(next.due_date)}
                          </span>
                        </p>
                      ) : (
                        <p className="flex items-center gap-2 text-lg font-semibold">
                          <CheckCircle2 aria-hidden className="size-5" />
                          No tenés cuotas por pagar.
                        </p>
                      )}
                      <dl className="grid grid-cols-2 gap-2 text-sm">
                        <div
                          className={cn(
                            'grid rounded-2xl px-3 py-2',
                            overdue > 0 ? 'bg-white/10' : 'bg-background/70 text-foreground',
                          )}
                        >
                          <dt className="text-xs opacity-80">Por pagar</dt>
                          <dd className="text-xl font-black tabular-nums">{pending}</dd>
                        </div>
                        <div
                          className={cn(
                            'grid rounded-2xl px-3 py-2',
                            overdue > 0 ? 'bg-white/10' : 'bg-background/70 text-foreground',
                          )}
                        >
                          <dt className="text-xs opacity-80">Pagadas</dt>
                          <dd className="text-xl font-black tabular-nums">{paid}</dd>
                        </div>
                      </dl>
                      {next && (
                        <Link
                          href="/inicio#renovar"
                          className={cn(
                            'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                            overdue > 0
                              ? 'bg-brand text-brand-foreground focus-visible:ring-brand focus-visible:ring-offset-[#0b0b0b]'
                              : 'bg-brand-foreground text-brand focus-visible:ring-brand-foreground focus-visible:ring-offset-brand',
                          )}
                        >
                          Cómo pagar
                        </Link>
                      )}
                    </div>

                    <div className="grid gap-3">
                      <h3 className="pt-2 text-sm lg:pt-0 font-semibold text-muted-foreground">Historial</h3>
                      <ul className="grid gap-2">
                        {invoices.map((invoice, i) => {
                          const state = STATE[states[i]!];
                          // Misma regla que /g/[slug]: el saldo solo cuando no es ni cero ni el monto entero.
                          const showBalance =
                            Number(invoice.balance) > 0 && Number(invoice.balance) !== Number(invoice.amount);
                          const note = adjustmentNote(invoice.adjustments);
                          return (
                            <li
                              key={invoice.invoice_id}
                              className="relative overflow-hidden rounded-2xl border bg-card p-4 pl-5"
                            >
                              <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1.5', state.rail)} />
                              <div className="flex items-start justify-between gap-3">
                                <div className="grid min-w-0 gap-0.5">
                                  <p className="font-semibold first-letter:uppercase">
                                    Cuota de {monthOf(invoice.period_start)}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    {states[i] === 'overdue'
                                      ? 'Venció el'
                                      : invoice.status === 'paid'
                                        ? 'Vencía el'
                                        : 'Vence el'}{' '}
                                    {formatDate(invoice.due_date)}
                                  </p>
                                </div>
                                <div className="grid shrink-0 justify-items-end gap-1">
                                  <span className="font-bold whitespace-nowrap tabular-nums">
                                    {formatMoney(invoice.amount)}
                                  </span>
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
                                      state.pill,
                                    )}
                                  >
                                    <state.Icon aria-hidden className="size-3.5" />
                                    {state.label}
                                  </span>
                                </div>
                              </div>
                              {showBalance && (
                                <p className="mt-2 rounded-xl bg-muted px-3 py-1.5 text-sm">
                                  Te falta pagar <span className="font-semibold">{formatMoney(invoice.balance)}</span>
                                </p>
                              )}
                              {/* Sin esto, un descuento o un recargo se ven como un número que no cierra. */}
                              {note && <p className="mt-2 text-sm text-muted-foreground">{note}</p>}
                            </li>
                          );
                        })}
                      </ul>
                      <p className="text-xs text-muted-foreground">
                        Ves las cuotas del último año y las que tengas por pagar.
                      </p>
                    </div>
                  </div>
                )}
              </section>
            );
          })
        )}
      </main>
    </>
  );
}
