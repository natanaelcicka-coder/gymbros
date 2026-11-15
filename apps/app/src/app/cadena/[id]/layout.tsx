import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  LayoutDashboard,
  Lock,
  LogOut,
  Network,
  Settings,
  UserCog,
  UserRound,
} from 'lucide-react';
import { z } from 'zod';
import { mfaDaysLeft } from '@gymbros/core';
import { MfaBanner } from '@/app/(business)/panel/[slug]/mfa-banner';
import { SIDE_ITEM } from '@/app/(business)/panel/[slug]/nav';
import { PanelNav, type PanelNavItem } from '@/app/(business)/panel/[slug]/panel-nav';
import { NotificationBell } from '@/components/notification-bell';
import { TabBar, type TabItem } from '@/components/tab-bar';
import { CHAIN_ROLE_LABEL } from '@/lib/chain-labels';
import { ERROR_MESSAGES } from '@/lib/errors';
import { signOut } from '@/server/actions/auth';
import { getMyChains } from '@/server/chains';
import { requireProfile } from '@/server/workspaces';

const DAY_MONTH = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
});

// Fuera de (business): un supervisor de la cadena puede no ser del equipo de ningún gimnasio.
// Mismo armado que el panel del gimnasio: barra lateral en el escritorio, app bar y barra de abajo en el celular.
export default async function ChainLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const workspace = await requireProfile(`/cadena/${id}`);
  const chains = await getMyChains();
  const chain = chains.find((c) => c.chain_id === id);
  if (!chain) notFound();
  // Misma regla que el panel del gimnasio: 14 días de gracia desde el alta en la cadena, después el segundo factor.
  if (!chain.mfa_ok) redirect(`/seguridad/mfa?next=/cadena/${id}`);
  const mfaDays = workspace.has_mfa ? null : mfaDaysLeft(chain.mfa_required_from);

  const base = `/cadena/${id}`;
  const holder = chain.role === 'holder';
  const roleLabel = `Cadena · ${CHAIN_ROLE_LABEL[chain.role] ?? chain.role}`;
  const sections = [
    { href: '', label: 'Resumen', Icon: LayoutDashboard, show: true },
    { href: '/gimnasios', label: 'Gimnasios', Icon: Building2, show: true },
    { href: '/equipo', label: 'Equipo', Icon: UserCog, show: holder },
    { href: '/ajustes', label: 'Ajustes', Icon: Settings, show: holder },
  ].filter((section) => section.show);
  const items: PanelNavItem[] = sections.map(({ href, label, Icon }) => ({
    href,
    label,
    group: 'Cadena',
    icon: <Icon aria-hidden className="size-[18px]" />,
  }));
  const tabItems: TabItem[] = sections.map(({ href, label, Icon }) => ({
    href: base + href,
    label,
    icon: <Icon aria-hidden className="size-5" />,
  }));
  // Para cambiar: otras cadenas y los gimnasios donde es del equipo.
  const otherChains = chains.filter((c) => c.chain_id !== id);
  const gyms = workspace.staff;

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      <aside className="hidden border-r bg-card text-foreground print:hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col">
        <div className="grid gap-4 px-3 pt-5">
          <Link
            href={base}
            aria-label={`${chain.name}, resumen de la cadena`}
            className="ml-2.5 w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-1.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img
              src="/brand/asset-2.svg"
              alt="GymBrOS"
              width={130}
              height={25}
              className="hidden h-6 w-auto dark:block"
            />
          </Link>
          {otherChains.length + gyms.length > 0 ? (
            <details className="group rounded-2xl border bg-card">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-2xl p-2.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <ChainCard name={chain.name} role={roleLabel} />
                <span className="sr-only">Cambiar de cadena o de gimnasio</span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <nav aria-label="Cambiar de cadena o de gimnasio" className="grid gap-2 border-t p-1.5">
                {otherChains.length > 0 && (
                  <ul aria-label="Cadenas" className="grid gap-0.5">
                    {otherChains.map((other) => (
                      <li key={other.chain_id}>
                        <Link href={`/cadena/${other.chain_id}`} className={SIDE_ITEM}>
                          <Network aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 break-words">{other.name}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {gyms.length > 0 && (
                  <ul aria-label="Tus gimnasios" className="grid gap-0.5">
                    {gyms.map((gym) => (
                      <li key={gym.gym_id}>
                        <Link href={`/panel/${gym.slug}`} className={SIDE_ITEM}>
                          <Building2 aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 break-words">{gym.gym_name}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </nav>
            </details>
          ) : (
            <div className="flex items-center gap-2.5 rounded-2xl border p-2.5">
              <ChainCard name={chain.name} role={roleLabel} />
            </div>
          )}
        </div>
        <PanelNav base={base} items={items} />
        <div className="grid gap-0.5 border-t px-3 py-3">
          <Link href="/panel" className={SIDE_ITEM}>
            <ArrowLeft aria-hidden className="size-[18px] text-muted-foreground" />
            Tus gimnasios
          </Link>
          <Link href="/perfil" className={SIDE_ITEM}>
            <UserRound aria-hidden className="size-[18px] text-muted-foreground" />
            Mi perfil
          </Link>
          <form action={signOut}>
            <button type="submit" className={`${SIDE_ITEM} w-full text-left text-destructive`}>
              <LogOut aria-hidden className="size-[18px]" />
              Cerrar sesión
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b bg-card px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:static md:px-8 md:pt-3">
          {/* En el celular no hay barra lateral: la flecha vuelve a los gimnasios. */}
          <Link
            href="/panel"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border bg-background hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          >
            <ArrowLeft aria-hidden className="size-4" />
            <span className="sr-only">Volver a tus gimnasios</span>
          </Link>
          <div className="flex min-w-0 flex-1 items-center gap-2.5 md:hidden">
            <ChainCard name={chain.name} role={roleLabel} />
          </div>
          <div aria-hidden className="hidden md:block md:flex-1" />
          <NotificationBell />
        </header>

        {!chain.writable && (
          <div
            role="status"
            className="flex items-start gap-2 border-b border-destructive/40 bg-destructive/10 px-4 py-3 text-sm print:hidden md:px-8"
          >
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            <p className="min-w-0 break-words">{ERROR_MESSAGES.CHAIN_NOT_IN_PLAN}</p>
          </div>
        )}

        {mfaDays !== null && (
          <MfaBanner requiredFrom={DAY_MONTH.format(new Date(chain.mfa_required_from))} daysLeft={mfaDays} />
        )}

        <main id="contenido" className="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 md:p-8">
          {children}
        </main>

        <TabBar items={tabItems} label="Secciones de la cadena" />
      </div>
    </div>
  );
}

/** Cuadrito lima con el ícono de cadena, nombre y rol (como la tarjeta del gimnasio en su panel). */
function ChainCard({ name, role }: { name: string; role: string }) {
  return (
    <>
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground"
      >
        <Network className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-bold">{name}</span>
        <span className="text-xs text-muted-foreground">{role}</span>
      </span>
    </>
  );
}
