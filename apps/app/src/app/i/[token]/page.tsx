import type { Metadata } from 'next';
import { createClient } from '@/lib/supabase/server';
import { gymLogoUrl } from '@/lib/gym-logo';
import { isLinkToken } from '@/lib/share';
import { LinkInvalid, LinkWelcome } from '@/components/link-welcome';
import { getWorkspaces, requireProfile } from '@/server/workspaces';
import { AcceptMemberInvite } from './accept-form';

export const metadata: Metadata = { title: 'Invitación del gimnasio' };

type Preview = { gym_name: string; gym_logo_path: string | null; member_name: string };

export default async function MemberInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const signedIn = (await getWorkspaces()) !== null;
  if (!isLinkToken(token)) return <LinkInvalid signedIn={signedIn} />;

  const next = `/i/${token}`;
  if (signedIn) await requireProfile(next);
  const supabase = await createClient();
  const { data } = await supabase.rpc('preview_member_invite', { p_token: token });
  const preview = data as unknown as Preview | null;
  if (!preview?.gym_name) return <LinkInvalid signedIn={signedIn} />;

  // 05 §2: antes de aceptar, a qué gimnasio y a qué ficha (nombre e inicial: el link pudo llegar a otra persona).
  const title = `Vas a vincularte a ${preview.gym_name} como ${preview.member_name}`;

  if (!signedIn) {
    return (
      <LinkWelcome
        title={title}
        lead="Creá tu cuenta en GymBrOS o entrá con la que ya tenés. Después aceptás la invitación y ves tus cuotas y el check-in."
        logoUrl={gymLogoUrl(preview.gym_logo_path)}
        gymName={preview.gym_name}
        next={next}
        signupLabel="Crear cuenta y aceptar"
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">
          Al aceptar, tu cuenta queda vinculada a tu ficha del gimnasio. Ahí vas a ver tus cuotas y hacer el check-in.
          Si no sos vos, no aceptes.
        </p>
      </div>
      <AcceptMemberInvite token={token} />
    </main>
  );
}
