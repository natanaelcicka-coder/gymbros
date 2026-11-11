import { redirect } from 'next/navigation';
import { requireProfile } from '@/server/workspaces';

// Crear el gimnasio es para alguien logueado y con MFA (05 §1), todavía sin ser staff de nada:
// por eso no está detrás del layout del panel, que manda a /inicio a quien no es staff.
export default async function AltaLayout({ children }: { children: React.ReactNode }) {
  const workspace = await requireProfile('/panel/nuevo');
  if (workspace.aal !== 'aal2') redirect('/seguridad/mfa?next=/panel/nuevo');
  return <>{children}</>;
}
