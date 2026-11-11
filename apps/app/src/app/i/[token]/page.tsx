import type { Metadata } from 'next';
import { requireProfile } from '@/server/workspaces';
import { AcceptMemberInvite } from './accept-form';

export const metadata: Metadata = { title: 'Invitación del gimnasio' };

export default async function MemberInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireProfile(`/i/${token}`);
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Te invitaron a usar GymBrOS</h1>
        <p className="text-sm text-muted-foreground">
          Al aceptar, tu cuenta queda vinculada a tu ficha del gimnasio. Ahí vas a ver tus cuotas y hacer el check-in.
        </p>
      </div>
      <AcceptMemberInvite token={token} />
    </main>
  );
}
