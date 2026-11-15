import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, LayoutDashboard, Ruler } from 'lucide-react';
import { safeNextPath } from '@gymbros/core';
import { Button } from '@gymbros/ui';
import { ThemeSelect } from '@/components/theme-select';
import { passkeyError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { signAvatarUrls } from '@/server/avatars';
import { signOut, signOutEverywhere } from '@/server/actions/auth';
import { getTheme } from '@/server/theme';
import { getWorkspaces } from '@/server/workspaces';
import { NameForm, PhoneForm, PreferencesForm, PushButton } from './settings-forms';
import { Passkeys } from './passkeys';
import { RemoveMfa } from './remove-mfa';
import { AvatarForm } from './avatar-form';

export const metadata: Metadata = { title: 'Tu perfil' };

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ llaves?: string; next?: string }>;
}) {
  const [workspace, supabase, theme, params] = await Promise.all([
    getWorkspaces(),
    createClient(),
    getTheme(),
    searchParams,
  ]);
  // resetPassword manda acá cuando cambió la contraseña y no pudo quitar las llaves; next: a dónde iba.
  const next = safeNextPath(params.next, '');
  const userId = workspace?.user_id ?? '';

  const [profile, contact, preferences, factors, passkeys] = await Promise.all([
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
    supabase.auth.passkey.list(),
  ]);
  const factor = factors.data?.totp.find((f) => f.status === 'verified');
  const avatarPath = profile.data?.avatar_path ?? null;
  const avatarUrl = avatarPath ? ((await signAvatarUrls(supabase, [avatarPath])).get(avatarPath) ?? null) : null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-8 p-6 md:max-w-2xl lg:grid lg:max-w-6xl lg:grid-cols-2 lg:gap-6 lg:py-8">
      <div className="grid gap-1 lg:col-span-2">
        <Link className="inline-flex min-h-11 w-fit items-center text-sm underline md:hidden" href="/inicio">
          ← Inicio
        </Link>
        <h1 className="text-2xl font-semibold">Tu perfil</h1>
      </div>

      {params.llaves === 'pendientes' && (
        <p role="alert" className="text-sm text-destructive">
          Cambiamos tu contraseña, pero no pudimos quitar tus llaves de acceso. Quitalas desde Perfil.{' '}
          <a className="font-medium text-foreground underline underline-offset-4" href="#llaves-de-acceso">
            Ver mis llaves
          </a>
          {next && (
            <>
              {' · '}
              <Link className="font-medium text-foreground underline underline-offset-4" href={next}>
                Continuar
              </Link>
            </>
          )}
        </p>
      )}

      {/* El staff llega desde "Mi perfil" del panel y /inicio no lo devuelve ahí. */}
      {(workspace?.staff.length ?? 0) > 0 && (
        <Link
          href="/panel"
          className="flex min-h-11 items-center gap-3 rounded-2xl border bg-card px-4 py-2 font-semibold hover:bg-accent lg:col-span-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
          >
            <LayoutDashboard className="size-4" />
          </span>
          <span className="flex-1">Ir al panel</span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </Link>
      )}

      {/* Mi progreso no es pestaña: se entra por acá y por los accesos rápidos de Inicio. */}
      <Link
        href="/progreso"
        className="flex min-h-11 items-center gap-3 rounded-2xl border bg-card px-4 py-2 font-semibold hover:bg-accent lg:col-span-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
        >
          <Ruler className="size-4" />
        </span>
        <span className="grid flex-1">
          Mi progreso
          <span className="text-xs font-normal text-muted-foreground">Tus medidas, tu figura 3D y tu evolución</span>
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Tus datos</h2>
        <NameForm name={profile.data?.display_name ?? ''} />
      </section>

      {/* id: el carnet y el inicio traen acá con "Subí tu foto"; scroll-mt para que la barra de arriba no tape el título. */}
      <section id="foto" className="grid scroll-mt-24 content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Foto de perfil</h2>
        <AvatarForm name={profile.data?.display_name ?? ''} url={avatarUrl} />
      </section>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Teléfono</h2>
        <PhoneForm phoneHint={contact.data?.value_hint ?? null} />
        <p className="text-sm text-muted-foreground">
          {contact.data?.verified_at
            ? 'Verificado por el gimnasio.'
            : 'Todavía sin verificar: lo puede verificar la recepción cuando vayas.'}
        </p>
      </section>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Avisos</h2>
        <PreferencesForm
          emailEnabled={preferences.data?.email_enabled ?? true}
          pushEnabled={preferences.data?.push_enabled ?? true}
          motivationEnabled={preferences.data?.motivation_enabled ?? true}
        />
        <PushButton />
      </section>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Apariencia</h2>
        <ThemeSelect current={theme} />
      </section>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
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

      <section id="llaves-de-acceso" className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
        <h2 className="text-lg font-medium">Llaves de acceso</h2>
        <p className="text-sm text-muted-foreground">
          Con una llave entrás con la huella, la cara o el PIN de tu dispositivo, sin escribir la contraseña. Si tenés
          la verificación en dos pasos, igual te vamos a pedir el código.
        </p>
        {passkeys.error ? (
          <p className="text-sm">{passkeyError(passkeys.error)?.message}</p>
        ) : (
          <Passkeys passkeys={passkeys.data} />
        )}
      </section>

      <section className="grid content-start gap-2 lg:rounded-3xl lg:border lg:bg-card lg:p-6">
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
