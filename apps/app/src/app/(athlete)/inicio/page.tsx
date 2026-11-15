import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRight, Gift, IdCard, LayoutDashboard, Receipt, Ruler, Search, Wallet } from 'lucide-react';
import { formatDate, formatMoney } from '@gymbros/core';
import { AccessBadge } from '@/components/access-badge';
import { GymBar } from '@/components/gym-bar';
import { RenewInfo } from '@/components/renew-info';
import { getActiveGym } from '@/server/active-gym';
import { nextInvoice, openInvoices } from '@/server/athlete';
import { getMyMemberCard } from '@/server/member-card';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Inicio' };

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';
const ACTION = `flex min-h-16 items-center gap-4 rounded-2xl border bg-card px-4 py-3 hover:bg-accent ${FOCUS}`;
const ICON_BOX = 'grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground';

const QUICK = [
  { href: '/cuotas', label: 'Mis cuotas', Icon: Receipt },
  { href: '/progreso', label: 'Mi progreso', Icon: Ruler },
  { href: '#renovar', label: 'Cómo renovar', Icon: Wallet },
  { href: '/buscar', label: 'Otro gimnasio', Icon: Search },
];

export default async function InicioPage() {
  const [{ gyms, active }, workspace] = await Promise.all([getActiveGym(), getWorkspaces()]);
  const staff = workspace?.staff ?? [];

  if (!active) {
    // La PWA abre en /inicio (start_url): el staff sin membresía tiene que caer en su panel.
    if (staff.length > 0) redirect('/panel');
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-8">
        <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Pedile a tu gimnasio <span className="text-highlight">el link o el QR</span> para vincularte, o buscalo por su
          nombre. Cuando te acepten, acá vas a ver tus cuotas y tu check-in.
        </p>
        <Link
          className={`inline-flex min-h-11 w-fit items-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand/85 ${FOCUS}`}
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
  // Sin cuota abierta, el vencimiento que le importa es el del plan, que trae el carnet.
  const due = next?.due_date ?? card?.next_due_date ?? null;
  // Fechas ISO (aaaa-mm-dd) en la zona del gimnasio: se comparan como texto.
  const overdue = due !== null && card !== null && due < card.today;
  // El nombre sale del carnet, que ya se pide para el estado: sin consulta extra.
  const firstName = card?.display_name.trim().split(/\s+/)[0];
  const panelGym = staff.length === 1 ? staff[0] : undefined;
  const freePass = card?.free_pass ?? null;

  return (
    <>
      <GymBar gyms={gyms} active={active} next="/inicio" />
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-6">
        <h1 className="text-2xl font-bold">{firstName ? `Hola, ${firstName}` : 'Hola'}</h1>

        {staff.length > 0 && (
          <Link href={panelGym ? `/panel/${panelGym.slug}` : '/panel'} className={ACTION}>
            <span aria-hidden className={ICON_BOX}>
              <LayoutDashboard className="size-5" />
            </span>
            <span className="min-w-0 flex-1 break-words font-semibold">
              {panelGym ? `Abrir el panel de ${panelGym.gym_name}` : 'Abrir el panel'}
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        )}

        <section
          aria-labelledby="cuota-titulo"
          className="grid gap-4 rounded-3xl bg-brand p-5 text-brand-foreground shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="cuota-titulo" className="text-sm font-semibold uppercase tracking-wider">
              Tu cuota
            </h2>
            {/* Pastilla de fondo: el verde/amarillo/rojo del semáforo no se lee directo sobre lima. */}
            {card && (
              <span className="rounded-full bg-background px-3 py-1">
                <AccessBadge status={card.access_status} />
              </span>
            )}
          </div>

          {due ? (
            <p className="grid">
              <span className="text-sm font-medium">{overdue ? 'Venció el' : 'Vence el'}</span>
              <span className="text-4xl font-black leading-tight tabular-nums">{formatDate(due)}</span>
            </p>
          ) : (
            <p className="text-lg font-semibold">
              {/* Rojo sin cuota abierta es "sin plan" o "plan en pausa": "sin pendientes" al lado del rojo confunde. */}
              {card?.access_status === 'red'
                ? 'No tenés un plan activo. Consultá en la recepción.'
                : 'No tenés cuotas pendientes.'}
            </p>
          )}

          {(card || next) && (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {card && (
                <div className="grid min-w-0 gap-0.5">
                  <dt className="opacity-80">Plan</dt>
                  <dd className="break-words font-semibold">{card.plan_name ?? 'Sin plan'}</dd>
                </div>
              )}
              {next && (
                <div className="grid min-w-0 gap-0.5">
                  <dt className="opacity-80">Saldo de esa cuota</dt>
                  <dd className="whitespace-nowrap font-semibold">{formatMoney(next.balance)}</dd>
                </div>
              )}
            </dl>
          )}
          {pending > 1 && <p className="text-sm">Tenés {pending} cuotas pendientes.</p>}
          {card && freePass && (
            <p className="flex items-start gap-2 rounded-2xl bg-background p-3 text-sm text-foreground">
              <Gift aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <span className="font-semibold">
                  Tenés un pase libre{freePass.months > 0 && ` de ${freePass.months} ${freePass.months === 1 ? 'mes' : 'meses'}`}
                  {freePass.from > card.today && ` desde el ${formatDate(freePass.from)}`}.
                </span>{' '}
                Volvés a pagar desde el {formatDate(freePass.until)}.
              </span>
            </p>
          )}

          <Link
            href="/carnet"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-foreground px-6 font-semibold text-brand hover:bg-brand-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-brand"
          >
            <IdCard aria-hidden className="size-5" />
            Mostrar carnet
          </Link>
        </section>

        {/* Cuatro accesos en 2 × 2: en una sola fila, "Otro gimnasio" no entra en un celular de 375 px. */}
        <nav aria-label="Accesos rápidos" className="grid grid-cols-2 gap-3">
          {QUICK.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-3 text-sm font-semibold leading-tight hover:bg-accent ${FOCUS}`}
            >
              <span aria-hidden className={ICON_BOX}>
                <Icon className="size-5" />
              </span>
              {label}
            </Link>
          ))}
        </nav>

        {/* scroll-mt: que la barra fija de arriba no tape el título al saltar desde el acceso rápido. */}
        <section
          id="renovar"
          aria-labelledby="renovar-titulo"
          className="grid scroll-mt-24 gap-4 rounded-3xl border bg-card p-5"
        >
          <h2 id="renovar-titulo" className="text-lg font-semibold">
            Cómo renovar
          </h2>
          <RenewInfo instructions={active.payment_instructions} />
        </section>

        {/* En el celular lo cubre la barra de abajo; en escritorio no hay barra, así que quedan. */}
        <nav
          aria-label="Atajos"
          className="hidden flex-wrap gap-x-6 gap-y-1 border-t pt-4 text-sm text-muted-foreground md:flex"
        >
          <Link className="flex min-h-11 items-center underline" href="/cuotas">
            Mis cuotas
          </Link>
          <Link className="flex min-h-11 items-center underline" href="/progreso">
            Mi progreso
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
