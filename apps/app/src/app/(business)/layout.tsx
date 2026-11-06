import { redirect } from 'next/navigation';
import { getWorkspaces } from '@/server/workspaces';

// El panel es para el equipo del gimnasio, con MFA. El resto de la app tiene sus propias puertas.
export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  if (workspace.staff.length === 0) redirect('/inicio');
  if (workspace.aal !== 'aal2') redirect('/seguridad/mfa?next=/panel');
  return <>{children}</>;
}
