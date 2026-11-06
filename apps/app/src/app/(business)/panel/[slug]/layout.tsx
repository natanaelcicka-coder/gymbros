import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NotificationBell } from '@/components/notification-bell';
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
  if (!current) notFound();

  const items = NAV.filter((item) => item.roles.includes(current.role));

  return (
    <div className="flex min-h-screen flex-col">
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

        <main className="flex-1 p-4">{children}</main>
      </div>
    </div>
  );
}
