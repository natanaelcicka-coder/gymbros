import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Eye,
  Gift,
  Lock,
  LogOut,
  Menu,
  Plus,
  Search,
  UserRound,
  XCircle,
} from 'lucide-react';
import { gymToday, mfaDaysLeft } from '@gymbros/core';
import { initials } from '@/components/avatar';
import { NotificationBell } from '@/components/notification-bell';
import { TabBar, type TabItem } from '@/components/tab-bar';
import { canExport } from '@/lib/gym-plan';
import { planBanner } from '@/lib/saas-plan';
import { createClient } from '@/lib/supabase/server';
import { signOut } from '@/server/actions/auth';
import { SignOutForm } from '@/components/sign-out-form';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { MfaBanner } from './mfa-banner';
import { navFor, ROLE_LABEL, SIDE_ITEM, type Role } from './nav';
import { PanelNav, type PanelNavItem } from './panel-nav';

// Nunca solo color: cada aviso lleva su ícono y el texto dice qué pasa.
const BANNER = {
  suspended: { Icon: XCircle, className: 'border-destructive/40 bg-destructive/10', iconClass: 'text-destructive' },
  read_only: { Icon: Lock, className: 'border-destructive/40 bg-destructive/10', iconClass: 'text-destructive' },
  over_limit: { Icon: AlertTriangle, className: 'border-warning/40 bg-warning/10', iconClass: 'text-warning' },
  trial: { Icon: Clock, className: 'border-border bg-secondary', iconClass: 'text-foreground' },
  courtesy: { Icon: Gift, className: 'border-border bg-secondary', iconClass: 'text-foreground' },
} as const;

const DAY_MONTH = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
});

export default async function GymLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gyms = workspace?.staff ?? [];
  const current = gyms.find((gym) => gym.slug === slug);
  if (!current) {
    // T62: si el gimnasio cambió su @usuario, el link viejo lleva al nuevo durante 90 días.
    const { data: renamed } = await (await createClient()).rpc('resolve_gym_slug', { p_slug: slug });
    if (renamed && gyms.some((gym) => gym.slug === renamed)) redirect(`/panel/${renamed as unknown as string}`);
    notFound();
  }

  // La base ya no le muestra nada fuera de la gracia; acá lo mandamos a activarlo en vez de un panel vacío.
  if (!current.mfa_ok) redirect(`/seguridad/mfa?next=/panel/${slug}`);
  // Sin factor y en los 14 días de gracia: el aviso dice desde cuándo es obligatorio.
  const mfaDays = workspace?.has_mfa ? null : mfaDaysLeft(current.mfa_required_from);

  const supabase = await createClient();
  const [access, plan, pending] = await Promise.all([
    getGymAccess(current.gym_id),
    getGymPlan(current.gym_id),
    // Badge de Solicitudes: barra de recepción en el celular y barra lateral del escritorio. Con RLS; si falla, sin badge.
    current.role === 'reception' || current.role === 'owner'
      ? supabase
          .from('gym_join_requests')
          .select('id', { count: 'exact', head: true })
          .eq('gym_id', current.gym_id)
          .eq('status', 'pending')
          .then(({ count }) => count ?? 0)
      : 0,
  ]);
  const nav = navFor(current.role, plan);
  // Íconos ya armados en el servidor: un componente no se puede pasar como prop a un Client Component.
  const items: PanelNavItem[] = nav.map((item) => ({
    href: item.href,
    label: item.label,
    group: item.group,
    icon: <item.icon aria-hidden className="size-[18px]" />,
    count: item.href === '/solicitudes' ? pending : undefined,
  }));
  const canCharge = current.role === 'owner' || current.role === 'reception';
  const roleLabel = ROLE_LABEL[current.role] ?? current.role;
  // Para el cuadrito lima del gimnasio.
  const gymInitials = initials(current.gym_name);
  const banner = planBanner(access, gymToday(), current.role === 'owner', canExport(plan, access?.write_block));
  const bannerStyle = banner ? BANNER[banner.kind] : null;

  // Pestañas del celular: las del rol + "Más" (que se marca en cualquier ruta que no es pestaña), con Cobrar al medio.
  const base = `/panel/${slug}`;
  const role = current.role as Role;
  const tabs = nav.filter((item) => item.tab?.includes(role));
  const center = tabs.find((item) => item.center);
  const tabItems: TabItem[] = [
    ...tabs
      .filter((item) => !item.center)
      .map((item) => ({
        href: base + item.href,
        label: item.label,
        icon: <item.icon aria-hidden className="size-5" />,
        badge:
          item.href === '/solicitudes' && pending > 0
            ? { count: pending, srText: pending === 1 ? 'pendiente' : 'pendientes' }
            : undefined,
      })),
    { href: `${base}/mas`, label: 'Más', icon: <Menu aria-hidden className="size-5" />, rest: true },
  ];
  if (center) {
    tabItems.splice(Math.floor(tabItems.length / 2), 0, {
      href: base + center.href,
      label: center.label,
      icon: <center.icon aria-hidden className="size-5" />,
      center: true,
    });
  }

  return (
    <div className="flex min-h-dvh flex-col md:flex-row max-md:has-[[data-kiosk]]:[&>a]:hidden max-md:has-[[data-kiosk]]:[&>div>:not(main)]:hidden">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      {/* Barra lateral del escritorio, en los colores del tema. En el celular la reemplazan el header y la barra de abajo. */}
      {/* print:hidden en el menú y la barra: al imprimir (el cartel del QR) sale solo el contenido. */}
      <aside className="hidden border-r bg-card text-foreground print:hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col">
        <div className="grid gap-4 px-3 pt-5">
          <Link
            href={base}
            aria-label={`${current.gym_name}, inicio del panel`}
            className="ml-2.5 w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* Logo negro y lima en claro, blanco y lima en oscuro. */}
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
          {/* Con más de un gimnasio, la tarjeta se abre y cambia de gimnasio; <details> no necesita JS. */}
          {gyms.length > 1 ? (
            <details className="group rounded-2xl border bg-card">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-2xl p-2.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <GymCard initials={gymInitials} name={current.gym_name} role={roleLabel} />
                <span className="sr-only">Cambiar de gimnasio</span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <nav aria-label="Cambiar de gimnasio" className="border-t p-1.5">
                <ul className="grid gap-0.5">
                  {gyms.map((gym) => (
                    <li key={gym.gym_id}>
                      <Link
                        href={`/panel/${gym.slug}`}
                        aria-current={gym.slug === slug ? 'true' : undefined}
                        className={`${SIDE_ITEM} ${gym.slug === slug ? 'bg-accent font-bold text-accent-foreground hover:bg-accent' : ''}`}
                      >
                        <span className="min-w-0 flex-1 break-words">{gym.gym_name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </details>
          ) : (
            <div className="flex items-center gap-2.5 rounded-2xl border p-2.5">
              <GymCard initials={gymInitials} name={current.gym_name} role={roleLabel} />
            </div>
          )}
        </div>
        <PanelNav slug={slug} items={items} />
        <div className="grid gap-0.5 border-t px-3 py-3">
          <Link href="/perfil" className={SIDE_ITEM}>
            <UserRound aria-hidden className="size-[18px] text-muted-foreground" />
            Mi perfil
          </Link>
          {(workspace?.memberships.length ?? 0) > 0 && (
            <Link href="/inicio" className={SIDE_ITEM}>
              <Eye aria-hidden className="size-[18px] text-muted-foreground" />
              Ver como socio
            </Link>
          )}
          {/* El mismo cierre de sesión que "Más" en el celular. */}
          <SignOutForm action={signOut}>
            <button type="submit" className={`${SIDE_ITEM} w-full text-left text-destructive`}>
              <LogOut aria-hidden className="size-[18px]" />
              Cerrar sesión
            </button>
          </SignOutForm>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* En el celular es la app bar: queda pegada arriba con el gimnasio, el rol y la campanita. */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b bg-card px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:static md:px-8 md:pt-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 md:hidden">
            <GymCard initials={gymInitials} name={current.gym_name} role={roleLabel} />
          </div>
          {/* Lupa del celular: el mismo destino que el buscador del escritorio. */}
          <Link
            href={`${base}/socios`}
            aria-label="Buscar socio"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border bg-background hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          >
            <Search aria-hidden className="size-4" />
          </Link>
          {/* Desde md: lleva a Socios, que abre con el buscador enfocado. Link y no input: lo buscado nunca va en la URL. */}
          <Link
            href={`${base}/socios`}
            className="hidden h-11 items-center gap-2 rounded-xl border bg-muted px-3 text-sm text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex md:min-w-0 md:max-w-md md:flex-[1_1_11rem] lg:basis-64"
          >
            <Search aria-hidden className="size-[18px] shrink-0" />
            <span className="truncate">Buscá un socio</span>
          </Link>
          {/* En el celular, cambiar de gimnasio y "Mi perfil" viven en "Más"; en el escritorio, en la barra lateral. */}
          <div aria-hidden className="hidden md:block md:flex-1" />
          <NotificationBell />
          {canCharge && (
            <Link
              href={`${base}/cobros/registrar`}
              className="hidden h-11 items-center gap-2 whitespace-nowrap rounded-full bg-brand px-4 text-sm font-bold text-brand-foreground hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:inline-flex"
            >
              <Plus aria-hidden className="size-[18px]" />
              Cobrar
            </Link>
          )}
        </header>

        {banner && bannerStyle && (
          <div
            className={`flex items-start gap-2 border-b px-4 py-3 text-sm print:hidden md:px-8 ${bannerStyle.className}`}
            role="status"
          >
            <bannerStyle.Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${bannerStyle.iconClass}`} />
            <p className="min-w-0 break-words">
              {banner.text}{' '}
              {banner.choosePlan && (
                <Link className="font-semibold underline underline-offset-4" href={`${base}/plan-gymbros`}>
                  Elegí tu plan
                </Link>
              )}
            </p>
          </div>
        )}

        {mfaDays !== null && (
          <MfaBanner requiredFrom={DAY_MONTH.format(new Date(current.mfa_required_from))} daysLeft={mfaDays} />
        )}

        {/* min-w-0: sin esto, una tabla ancha estira toda la página en el celular en vez de deslizarse. */}
        <main id="contenido" className="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 print:p-0 md:p-8">
          {children}
        </main>

        {/* Después de <main> en el DOM. El kiosco va a pantalla completa: ahí no hay barra. */}
        <TabBar items={tabItems} hideOn={[`${base}/checkin`]} />
      </div>
    </div>
  );
}

/** Cuadrito lima con las iniciales, nombre y rol del gimnasio actual (arriba de la barra lateral). */
function GymCard({ initials, name, role }: { initials: string; name: string; role: string }) {
  return (
    <>
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-sm font-black text-brand-foreground"
      >
        {initials}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-bold">{name}</span>
        <span className="text-xs text-muted-foreground">{role}</span>
      </span>
    </>
  );
}
