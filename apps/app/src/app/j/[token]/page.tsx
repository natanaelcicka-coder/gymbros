import type { Metadata } from 'next';
import { requireProfile } from '@/server/workspaces';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { RequestJoinForm } from './request-form';

export const metadata: Metadata = { title: 'Ingresar a un gimnasio' };

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireProfile(`/j/${token}`);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('preview_join_link', { p_token: token });
  const gymName = (data as { gym_name?: string } | null)?.gym_name;

  if (error || !gymName) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
        <h1 className="text-2xl font-semibold">Este link no sirve</h1>
        <p className="text-sm text-muted-foreground">
          Puede haber vencido o el gimnasio generó uno nuevo. Pedile el QR actualizado en la recepción.
        </p>
        <Link className="text-sm underline" href="/inicio">
          Volver
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Pedir ingreso a {gymName}</h1>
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
