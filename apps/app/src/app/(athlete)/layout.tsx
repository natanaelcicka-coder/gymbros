import { redirect } from 'next/navigation';
import { getWorkspaces } from '@/server/workspaces';

// Sin perfil no se entra a ninguna pantalla del deportista (T11): primero el onboarding.
export default async function AthleteLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  return <>{children}</>;
}
