import type { Metadata } from 'next';
import { requireProfile } from '@/server/workspaces';
import Link from 'next/link';
import { AcceptInviteForm } from '@/components/accept-invite-form';
import { acceptInviteAction } from '@/server/actions/staff';

export const metadata: Metadata = { title: 'Invitación al equipo' };

export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireProfile(`/equipo/aceptar/${token}`);

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Te invitaron al equipo</h1>
        <p className="text-sm text-muted-foreground">
          Aceptá con la cuenta del email invitado. La verificación en dos pasos es obligatoria a los 14 días de sumarte
          al equipo o desde que la actives, si lo hacés antes.
        </p>
      </div>
      <AcceptInviteForm token={token} acceptAction={acceptInviteAction} />
      <Link className="text-sm underline" href="/inicio">
        Ahora no
      </Link>
    </main>
  );
}
