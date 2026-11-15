import { redirect } from 'next/navigation';
import { Bell, CircleUser, House, IdCard, LayoutDashboard, Receipt } from 'lucide-react';
import { unreadCount } from '@/components/notification-bell';
import { TabBar, TopNav, type TabItem } from '@/components/tab-bar';
import { getWorkspaces } from '@/server/workspaces';

const ICON = 'size-5';

// Sin perfil no se entra a ninguna pantalla del deportista (T11): primero el onboarding.
export default async function AthleteLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  const unread = await unreadCount();

  const avisos: TabItem = {
    href: '/avisos',
    label: 'Avisos',
    icon: <Bell aria-hidden className={ICON} />,
    badge: { count: unread, srText: 'sin leer' },
  };
  const perfil: TabItem = { href: '/perfil', label: 'Perfil', icon: <CircleUser aria-hidden className={ICON} /> };
  // El staff sin membresía no tiene cuotas ni carnet: su lugar es el panel (08 §3.1).
  const tabs: TabItem[] =
    workspace.memberships.length === 0 && workspace.staff.length > 0
      ? [{ href: '/panel', label: 'Panel', icon: <LayoutDashboard aria-hidden className={ICON} /> }, avisos, perfil]
      : [
          { href: '/inicio', label: 'Inicio', icon: <House aria-hidden className={ICON} /> },
          { href: '/cuotas', label: 'Cuotas', icon: <Receipt aria-hidden className={ICON} /> },
          { href: '/carnet', label: 'Carnet', icon: <IdCard aria-hidden className={ICON} />, center: true },
          avisos,
          perfil,
        ];

  return (
    <>
      {/* Escritorio: menú de arriba con las mismas pestañas (Avisos lleva su contador). Celular: barra de abajo. */}
      <TopNav items={tabs} home={tabs[0]!.href} hideOn={['/c/']} />
      {children}
      <TabBar items={tabs} hideOn={['/c/']} />
    </>
  );
}
