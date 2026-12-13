import type { Metadata } from 'next';
import Link from 'next/link';
import { requireProfile } from '@/server/workspaces';
import { AcceptInviteForm } from '@/components/accept-invite-form';
import { acceptChainStaffInviteAction } from '@/server/actions/chains';

export const metadata: Metadata = { title: 'Invitación a una cadena' };

export default async function AcceptChainInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireProfile(`/cadena/aceptar/${token}`);

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Te invitaron a una cadena</h1>
        <p className="text-sm text-muted-foreground">
          Aceptá con la cuenta del email invitado. Vas a ver los números de los gimnasios de la cadena (nunca los datos
          de sus socios). Después te vamos a pedir activar la verificación en dos pasos.
        </p>
      </div>
      <AcceptInviteForm token={token} acceptAction={acceptChainStaffInviteAction} />
      <Link className="text-sm underline" href="/inicio">
        Ahora no
      </Link>
    </main>
  );
}
