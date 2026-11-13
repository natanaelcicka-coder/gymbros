import { redirect } from 'next/navigation';
import { NotificationBell } from '@/components/notification-bell';
import { getWorkspaces } from '@/server/workspaces';

// Sin perfil no se entra a ninguna pantalla del deportista (T11): primero el onboarding.
export default async function AthleteLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  return (
    <>
      {/* Flota para no romper las pantallas a pantalla completa (check-in, invitaciones). GymBar le deja lugar. */}
      <div className="fixed right-3 top-3 z-50">
        <NotificationBell />
      </div>
      {children}
    </>
  );
}
