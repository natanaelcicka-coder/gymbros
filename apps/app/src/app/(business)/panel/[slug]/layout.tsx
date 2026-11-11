import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { NotificationBell } from '@/components/notification-bell';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getWorkspaces } from '@/server/workspaces';

const ROLE_LABEL: Record<string, string> = { owner: 'Dueño', reception: 'Recepción', trainer: 'Entrenador' };

// Las pantallas que todavía no existen se muestran apagadas: el menú refleja el rol desde el día uno.
const NAV: { href: string; label: string; roles: string[]; ready?: boolean }[] = [
  { href: '', label: 'Inicio', roles: ['owner', 'reception', 'trainer'], ready: true },
  { href: '/socios', label: 'Socios', roles: ['owner', 'reception', 'trainer'], ready: true },
  { href: '/solicitudes', label: 'Solicitudes', roles: ['owner', 'reception'], ready: true },
  { href: '/cobros/registrar', label: 'Cobrar', roles: ['owner', 'reception'], ready: true },
  { href: '/morosos', label: 'Morosos', roles: ['owner', 'reception'], ready: true },
  { href: '/en-riesgo', label: 'En riesgo', roles: ['owner', 'reception'], ready: true },
  { href: '/planes', label: 'Planes', roles: ['owner'], ready: true },
  { href: '/plan-gymbros', label: 'Plan GymBrOS', roles: ['owner'], ready: true },
  { href: '/reportes', label: 'Reportes', roles: ['owner'], ready: true },
  { href: '/checkin', label: 'Check-in', roles: ['owner', 'reception', 'trainer'], ready: true },
  { href: '/equipo', label: 'Equipo', roles: ['owner'], ready: true },
  { href: '/configuracion', label: 'Configuración', roles: ['owner'], ready: true },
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

  const items = NAV.filter((item) => item.roles.includes(current.role));

  const supabase = await createClient();
  const { data: accessData } = await supabase.rpc('my_gym_access', { p_gym_id: current.gym_id });
  const writable = (accessData as { writable?: boolean } | null)?.writable !== false;

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <span className="font-semibold">{current.gym_name}</span>
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
          {ROLE_LABEL[current.role] ?? current.role}
        </span>

        {gyms.length > 1 && (
          <nav aria-label="Cambiar de gimnasio" className="flex flex-wrap gap-2 text-sm">
            {gyms.map((gym) => (
              <Link
                key={gym.gym_id}
                href={`/panel/${gym.slug}`}
                className={gym.slug === slug ? 'font-medium underline' : 'underline text-muted-foreground'}
              >
                {gym.gym_name}
              </Link>
            ))}
          </nav>
        )}

        <Link className="ml-auto text-sm underline" href="/perfil">
          Mi perfil
        </Link>
        <NotificationBell />
      </header>

      {!writable && (
        <p className="border-b border-destructive/40 bg-destructive/10 px-4 py-3 text-sm" role="status">
          <strong>Tu gimnasio está suspendido en GymBrOS.</strong> Podés ver y exportar tus datos, pero no cargar
          cambios. Escribinos a {SUPPORT_EMAIL}.
        </p>
      )}

      <div className="flex flex-1 flex-col md:flex-row">
        <nav aria-label="Secciones" className="border-b p-2 md:w-56 md:border-b-0 md:border-r">
          <ul className="grid gap-1">
            {items.map((item) => (
              <li key={item.label}>
                {item.ready ? (
                  <Link
                    className={`block rounded-md px-3 py-2 text-sm ${
                      item.href === '' ? 'bg-accent font-medium' : 'hover:bg-accent'
                    }`}
                    href={`/panel/${slug}${item.href}`}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span aria-disabled className="block px-3 py-2 text-sm text-muted-foreground">
                    {item.label} <span className="text-xs">(pronto)</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <main id="contenido" className="flex-1 p-4">{children}</main>
      </div>
    </div>
  );
}

