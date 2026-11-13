import type { Metadata } from 'next';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { gymLogoUrl } from '@/lib/gym-logo';
import { isLinkToken } from '@/lib/share';
import { LinkInvalid, LinkWelcome } from '@/components/link-welcome';
import { getWorkspaces, requireProfile } from '@/server/workspaces';
import { RequestJoinForm } from './request-form';

export const metadata: Metadata = { title: 'Ingresar a un gimnasio' };

type Preview = { gym_name: string; gym_logo_path: string | null };

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const signedIn = (await getWorkspaces()) !== null;
  if (!isLinkToken(token)) return <LinkInvalid signedIn={signedIn} />;

  // Sin sesión es la bienvenida del cartel: de qué gimnasio es y cómo crear la cuenta (la RPC deja entrar a anon).
  const next = `/j/${token}`;
  if (signedIn) await requireProfile(next);
  const supabase = await createClient();
  const { data } = await supabase.rpc('preview_join_link', { p_token: token });
  const preview = data as unknown as Preview | null;
  if (!preview?.gym_name) return <LinkInvalid signedIn={signedIn} />;

  if (!signedIn) {
    return (
      <LinkWelcome
        title={`Sumate a ${preview.gym_name}`}
        lead="Creá tu cuenta en GymBrOS y pedí el ingreso. El gimnasio lo aprueba y después ves tus cuotas y hacés el check-in desde el celular."
        logoUrl={gymLogoUrl(preview.gym_logo_path)}
        gymName={preview.gym_name}
        next={next}
        signupLabel="Crear cuenta y pedir ingreso"
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Pedir ingreso a {preview.gym_name}</h1>
        <p className="text-sm text-muted-foreground">
          El gimnasio revisa el pedido y lo vincula a tu ficha. Después vas a ver tus cuotas acá.
        </p>
      </div>
      <RequestJoinForm token={token} />
      <Link className="text-sm underline" href="/inicio">
        Ahora no
      </Link>
    </main>
  );
}
