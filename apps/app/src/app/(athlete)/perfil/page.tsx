import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/server';
import { signOut, signOutEverywhere } from '@/server/actions/auth';
import { getWorkspaces } from '@/server/workspaces';
import { RemoveMfa } from './remove-mfa';

export const metadata: Metadata = { title: 'Tu perfil' };

export default async function ProfilePage() {
  const [workspace, supabase] = await Promise.all([getWorkspaces(), createClient()]);
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp.find((f) => f.status === 'verified');

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-8 p-6">
      <h1 className="text-2xl font-semibold">Tu perfil</h1>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Verificación en dos pasos</h2>
        {factor ? (
          <>
            <p className="text-sm text-muted-foreground">
              Está activa. Si la quitás y sos parte del equipo de un gimnasio, no vas a poder entrar al panel hasta
              activarla de nuevo.
            </p>
            <RemoveMfa factorId={factor.id} />
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Todavía no la activaste.</p>
            <Button asChild variant="outline">
              <Link href="/seguridad/mfa?next=/perfil">Activarla</Link>
            </Button>
          </>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Sesiones</h2>
        <p className="text-sm text-muted-foreground">
          {workspace?.has_phone ? 'Tu teléfono está cargado.' : 'Todavía no cargaste tu teléfono.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <form action={signOut}>
            <Button type="submit" variant="outline">
              Cerrar sesión
            </Button>
          </form>
          <form action={signOutEverywhere}>
            <Button type="submit" variant="outline">
              Cerrar sesión en todos los dispositivos
            </Button>
          </form>
        </div>
      </section>
    </main>
  );
}
