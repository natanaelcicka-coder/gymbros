import { redirect } from 'next/navigation';
import { needsMfa } from '@gymbros/core';
import { getMyChains } from '@/server/chains';
import { getWorkspaces } from '@/server/workspaces';

// El panel es para el equipo del gimnasio. El segundo factor es obligatorio a los 14 días del alta en cada
// gimnasio, o apenas lo activa (la base lo vuelve a exigir). El resto de la app tiene sus propias puertas.
export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getWorkspaces();
  if (!workspace?.has_profile) redirect('/onboarding');
  // Un supervisor de cadena puede no ser del equipo de ningún gimnasio: /panel le muestra sus cadenas.
  if (workspace.staff.length === 0 && (await getMyChains()).length === 0) redirect('/inicio');
  if (needsMfa(workspace)) redirect('/seguridad/mfa?next=/panel');
  return <>{children}</>;
}
