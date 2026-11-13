import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarClock, ChevronRight, IdCard, Wallet } from 'lucide-react';
import { formatDate, formatMoney } from '@gymbros/core';
import { AccessBadge } from '@/components/access-badge';
import { GymBar } from '@/components/gym-bar';
import { RenewInfo } from '@/components/renew-info';
import { getActiveGym } from '@/server/active-gym';
import { nextInvoice, openInvoices } from '@/server/athlete';
import { getMyMemberCard } from '@/server/member-card';

export const metadata: Metadata = { title: 'Inicio' };

const ACTION =
  'flex min-h-16 items-center gap-4 rounded-2xl border bg-card px-5 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';

export default async function InicioPage() {
  const { gyms, active } = await getActiveGym();

  if (!active) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-8">
        <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Pedile a tu gimnasio <span className="text-highlight">el link o el QR</span> para vincularte, o buscalo por su
          nombre. Cuando te acepten, acá vas a ver tus cuotas y tu check-in.
        </p>
        <Link
          className="w-fit rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
          href="/buscar"
        >
          Buscar mi gimnasio
        </Link>
      </main>
    );
  }

  const card = await getMyMemberCard(active.gym_id);
  const next = nextInvoice(active);
  const pending = openInvoices(active).length;

  return (
    <>
      <GymBar gyms={gyms} active={active} next="/inicio" />
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-6">
        <h1 className="sr-only">Inicio</h1>

        {/* Las tres cosas que el socio viene a hacer, grandes y al alcance del pulgar. */}
        <nav aria-label="Acciones" className="grid gap-3">
          <Link
            href="/carnet"
            className={`${ACTION} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
          >
            <IdCard aria-hidden className="size-7 shrink-0" />
            <span className="grid flex-1">
              <span className="text-lg font-semibold">Mostrar carnet</span>
              <span className="text-sm opacity-80">Para la recepción</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </Link>
          <a href="#vencimiento" className={ACTION}>
            <CalendarClock aria-hidden className="size-7 shrink-0" />
            <span className="grid flex-1">
              <span className="text-lg font-semibold">¿Cuándo vence?</span>
              <span className="text-sm text-muted-foreground">
                {next ? `Próxima cuota: ${formatDate(next.due_date)}` : 'Sin cuotas pendientes'}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </a>
          <a href="#renovar" className={ACTION}>
            <Wallet aria-hidden className="size-7 shrink-0" />
            <span className="grid flex-1">
              <span className="text-lg font-semibold">Cómo renovar</span>
              <span className="text-sm text-muted-foreground">Cómo pagarle al gimnasio</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </a>
        </nav>

        {/* scroll-mt: que la barra fija no tape el título al saltar desde las acciones. */}
        <section id="vencimiento" aria-labelledby="vencimiento-titulo" className="grid scroll-mt-24 gap-4 rounded-2xl border bg-card p-5">
          <h2 id="vencimiento-titulo" className="text-lg font-semibold">
            ¿Cuándo vence?
          </h2>
          {card && <AccessBadge status={card.access_status} />}
          {next ? (
            <dl className="grid gap-2 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">Vence</dt>
                <dd className="text-lg font-semibold">{formatDate(next.due_date)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">Saldo de esa cuota</dt>
                <dd className="whitespace-nowrap text-lg font-semibold">{formatMoney(next.balance)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-success">No tenés cuotas pendientes.</p>
          )}
          {pending > 1 && <p className="text-sm text-muted-foreground">Tenés {pending} cuotas pendientes.</p>}
          <Link
            className="flex min-h-11 w-fit items-center text-sm font-semibold underline underline-offset-4"
            href="/cuotas"
          >
            Ver todas mis cuotas
          </Link>
        </section>

        <section id="renovar" aria-labelledby="renovar-titulo" className="grid scroll-mt-24 gap-4 rounded-2xl border bg-card p-5">
          <h2 id="renovar-titulo" className="text-lg font-semibold">
            Cómo renovar
          </h2>
          <RenewInfo instructions={active.payment_instructions} />
        </section>

        <nav aria-label="Atajos" className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-4 text-sm text-muted-foreground">
          <Link className="flex min-h-11 items-center underline" href="/cuotas">
            Mis cuotas
          </Link>
          <Link className="flex min-h-11 items-center underline" href="/buscar">
            Buscar otro gimnasio
          </Link>
          <Link className="flex min-h-11 items-center underline" href="/perfil">
            Mi perfil
          </Link>
        </nav>
      </main>
    </>
  );
}
