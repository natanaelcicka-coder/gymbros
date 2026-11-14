import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AlertTriangle, Clock, Gift, Lock, Menu, XCircle } from 'lucide-react';
import { gymToday, mfaDaysLeft } from '@gymbros/core';
import { NotificationBell } from '@/components/notification-bell';
import { TabBar, type TabItem } from '@/components/tab-bar';
import { canExport } from '@/lib/gym-plan';
import { planBanner } from '@/lib/saas-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { MfaBanner } from './mfa-banner';
import { navFor, ROLE_LABEL, type Role } from './nav';
import { PanelNav } from './panel-nav';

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
    // Badge de Solicitudes en la barra de recepción (el dueño lo ve en "Más"). Con RLS; si falla, sin badge.
    current.role === 'reception'
      ? supabase
          .from('gym_join_requests')
          .select('id', { count: 'exact', head: true })
          .eq('gym_id', current.gym_id)
          .eq('status', 'pending')
          .then(({ count }) => count ?? 0)
      : 0,
  ]);
  const nav = navFor(current.role, plan);
  const items = nav.map(({ href, label }) => ({ href, label }));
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
    <div className="flex min-h-dvh flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      {/* Barra negra con la marca, como los bloques oscuros de la landing. En el celular la reemplazan el header y la barra de abajo. */}
      {/* print:hidden en el menú y la barra: al imprimir (el cartel del QR) sale solo el contenido. */}
      <aside className="hidden bg-[#0b0b0b] text-white print:hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col">
        <div className="grid gap-4 px-6 pb-6 pt-7">
          <Link
            href={base}
            aria-label={`${current.gym_name}, inicio del panel`}
            className="w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-2.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
          </Link>
          <div className="flex min-w-0 flex-col items-start gap-2 rounded-2xl bg-white/5 px-3.5 py-3 ring-1 ring-white/10">
            {/* En la barra angosta, el nombre va arriba del rol para no cortarse. */}
            <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-bold">{current.gym_name}</span>
            <span className="shrink-0 rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-brand-foreground">
              {ROLE_LABEL[current.role] ?? current.role}
            </span>
          </div>
        </div>
        <PanelNav slug={slug} items={items} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* En el celular es la app bar: queda pegada arriba con el gimnasio, el rol y la campanita. */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b bg-card px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:static md:bg-background md:px-8 md:pt-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">
            <p className="line-clamp-1 min-w-0 font-bold">{current.gym_name}</p>
            <span className="shrink-0 rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-brand-foreground">
              {ROLE_LABEL[current.role] ?? current.role}
            </span>
          </div>
          {/* En el celular, cambiar de gimnasio y "Mi perfil" viven en "Más". */}
          {gyms.length > 1 && (
            <nav aria-label="Cambiar de gimnasio" className="hidden flex-wrap gap-1.5 text-sm md:flex">
              {gyms.map((gym) => (
                <Link
                  key={gym.gym_id}
                  href={`/panel/${gym.slug}`}
                  aria-current={gym.slug === slug ? 'page' : undefined}
                  className={`rounded-full px-3 py-1 ${
                    gym.slug === slug ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-accent'
                  }`}
                >
                  {gym.gym_name}
                </Link>
              ))}
            </nav>
          )}
          <Link
            className="ml-auto hidden text-sm font-medium underline-offset-4 hover:underline md:inline"
            href="/perfil"
          >
            Mi perfil
          </Link>
          <NotificationBell />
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
