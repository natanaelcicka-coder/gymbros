import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/server';
import { signAvatarUrls } from '@/server/avatars';
import { signOut, signOutEverywhere } from '@/server/actions/auth';
import { getWorkspaces } from '@/server/workspaces';
import { NameForm, PhoneForm, PreferencesForm, PushButton } from './settings-forms';
import { RemoveMfa } from './remove-mfa';
import { AvatarForm } from './avatar-form';

export const metadata: Metadata = { title: 'Tu perfil' };

export default async function ProfilePage() {
  const [workspace, supabase] = await Promise.all([getWorkspaces(), createClient()]);
  const userId = workspace?.user_id ?? '';

  const [profile, contact, preferences, factors] = await Promise.all([
    supabase.from('profiles').select('display_name, avatar_path').eq('user_id', userId).maybeSingle(),
    supabase
      .from('user_contacts')
      .select('value_hint, verified_at')
      .eq('user_id', userId)
      .eq('kind', 'phone')
      .maybeSingle(),
    supabase
      .from('notification_preferences')
      .select('email_enabled, push_enabled, motivation_enabled')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase.auth.mfa.listFactors(),
  ]);
  const factor = factors.data?.totp.find((f) => f.status === 'verified');
  const avatarPath = profile.data?.avatar_path ?? null;
  const avatarUrl = avatarPath ? ((await signAvatarUrls(supabase, [avatarPath])).get(avatarPath) ?? null) : null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-8 p-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap gap-4">
          <Link className="text-sm underline" href="/inicio">
            ← Inicio
          </Link>
          {/* El staff llega desde "Mi perfil" del panel y /inicio no lo devuelve ahí. */}
          {(workspace?.staff.length ?? 0) > 0 && (
            <Link className="text-sm underline" href="/panel">
              ← Panel
            </Link>
          )}
        </div>
        <h1 className="text-2xl font-semibold">Tu perfil</h1>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Tus datos</h2>
        <NameForm name={profile.data?.display_name ?? ''} />
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Foto de perfil</h2>
        <AvatarForm name={profile.data?.display_name ?? ''} url={avatarUrl} />
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Teléfono</h2>
        <PhoneForm phoneHint={contact.data?.value_hint ?? null} />
        <p className="text-sm text-muted-foreground">
          {contact.data?.verified_at
            ? 'Verificado por el gimnasio.'
            : 'Todavía sin verificar: lo puede verificar la recepción cuando vayas.'}
        </p>
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Avisos</h2>
        <PreferencesForm
          emailEnabled={preferences.data?.email_enabled ?? true}
          pushEnabled={preferences.data?.push_enabled ?? true}
          motivationEnabled={preferences.data?.motivation_enabled ?? true}
        />
        <PushButton />
      </section>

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
            <p className="text-sm text-muted-foreground">Es opcional para socios y obligatoria para el staff.</p>
            <Button asChild variant="outline">
              <Link href="/seguridad/mfa?next=/perfil">Activarla</Link>
            </Button>
          </>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Sesiones</h2>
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
