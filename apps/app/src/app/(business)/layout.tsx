import { redirect } from 'next/navigation';
import { needsMfa } from '@gymbros/core';
import { getWorkspaces } from '@/server/workspaces';

// El panel es para el equipo del gimnasio. El segundo factor es obligatorio a los 14 días del alta en cada
// gimnasio, o apenas lo activa (la base lo vuelve a exigir). El resto de la app tiene sus propias puertas.
export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  if (workspace.staff.length === 0) redirect('/inicio');
  if (needsMfa(workspace)) redirect('/seguridad/mfa?next=/panel');
  return <>{children}</>;
}
