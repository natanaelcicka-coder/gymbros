import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { newGymPath, readNewGymPrefill } from '@/lib/gym-handle';
import { requireProfile } from '@/server/workspaces';
import { CreateGymForm } from './create-gym-form';

export const metadata: Metadata = { title: 'Nuevo gimnasio' };

type Params = {
  nombre?: string | string[];
  usuario?: string | string[];
  sede?: string | string[];
  codigo?: string | string[];
};

// Crear el gimnasio es para alguien logueado, todavía sin ser staff de nada: por eso no está detrás del
// layout del panel, que manda a /inicio a quien no es staff. El gimnasio nuevo arranca sus 14 días de gracia
// sin segundo factor; si ya lo activó, se lo pedimos (create_gym también lo exige).
export default async function NewGymPage({ searchParams }: { searchParams: Promise<Params> }) {
  const prefill = readNewGymPrefill(await searchParams);
  // Lo que eligió en /empezar sigue en la URL a través del onboarding (y del código, si ya tiene MFA).
  const here = prefill.name || prefill.slug || prefill.code ? newGymPath(prefill) : '/panel/nuevo';
  const workspace = await requireProfile(here);
  if (workspace.has_mfa && workspace.aal !== 'aal2') redirect(`/seguridad/mfa?next=${encodeURIComponent(here)}`);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Creá tu gimnasio</h1>
        <p className="text-sm text-muted-foreground">Con esto ya podés cargar planes y socios.</p>
      </div>
      <CreateGymForm defaults={prefill} />
    </main>
  );
}
