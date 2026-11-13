import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { NotificationBell } from '@/components/notification-bell';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getGymWritable, getWorkspaces } from '@/server/workspaces';
import { PanelNav } from './panel-nav';

const ROLE_LABEL: Record<string, string> = { owner: 'Dueño', reception: 'Recepción', trainer: 'Entrenador' };

const NAV: { href: string; label: string; roles: string[] }[] = [
  { href: '', label: 'Inicio', roles: ['owner', 'reception', 'trainer'] },
  { href: '/socios', label: 'Socios', roles: ['owner', 'reception', 'trainer'] },
  { href: '/solicitudes', label: 'Solicitudes', roles: ['owner', 'reception'] },
  { href: '/sumar-socios', label: 'Sumar socios', roles: ['owner', 'reception'] },
  { href: '/cobros/registrar', label: 'Cobrar', roles: ['owner', 'reception'] },
  { href: '/morosos', label: 'Morosos', roles: ['owner', 'reception'] },
  { href: '/en-riesgo', label: 'En riesgo', roles: ['owner', 'reception'] },
  { href: '/planes', label: 'Planes', roles: ['owner'] },
  { href: '/plan-gymbros', label: 'Plan GymBrOS', roles: ['owner'] },
  { href: '/reportes', label: 'Reportes', roles: ['owner'] },
  { href: '/checkin', label: 'Check-in', roles: ['owner', 'reception'] },
  { href: '/equipo', label: 'Equipo', roles: ['owner'] },
  { href: '/configuracion', label: 'Configuración', roles: ['owner'] },
];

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

  const items = NAV.filter((item) => item.roles.includes(current.role)).map(({ href, label }) => ({ href, label }));

  const writable = await getGymWritable(current.gym_id);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      {/* Barra negra con la marca, como los bloques oscuros de la landing */}
      {/* print:hidden en el menú y la barra: al imprimir (el cartel del QR) sale solo el contenido. */}
      <aside className="bg-[#0b0b0b] text-white print:hidden md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
        <div className="grid gap-4 px-4 pb-3 pt-4 md:px-6 md:pb-6 md:pt-7">
          <Link
            href={`/panel/${slug}`}
            aria-label={`${current.gym_name}, inicio del panel`}
            className="w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-2.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
          </Link>
          <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-white/5 px-3.5 py-3 ring-1 ring-white/10 md:flex-col md:items-start">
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
        <header className="flex flex-wrap items-center gap-3 border-b bg-background px-4 py-3 print:hidden md:px-8">
          {gyms.length > 1 && (
            <nav aria-label="Cambiar de gimnasio" className="flex flex-wrap gap-1.5 text-sm">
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
          <Link className="ml-auto text-sm font-medium underline-offset-4 hover:underline" href="/perfil">
            Mi perfil
          </Link>
          <NotificationBell />
        </header>

        {!writable && (
          <p
            className="border-b border-destructive/40 bg-destructive/10 px-4 py-3 text-sm print:hidden md:px-8"
            role="status"
          >
            <strong>Tu gimnasio está suspendido en GymBrOS.</strong> Podés ver y exportar tus datos, pero no cargar
            cambios. Escribinos a {SUPPORT_EMAIL}.
          </p>
        )}

        {/* min-w-0: sin esto, una tabla ancha estira toda la página en el celular en vez de deslizarse. */}
        <main id="contenido" className="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 print:p-0 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
