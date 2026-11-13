import type { Metadata } from 'next';
import { Button, Input, Label } from '@gymbros/ui';
import { AuthFrame } from '@/components/auth-frame';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Segundo factor' };

const ERRORS: Record<string, string> = {
  code: 'El código no es válido o ya venció. Probá con el que muestra ahora la app.',
  'no-factor': 'Tu cuenta no tiene el segundo factor activado. Activalo primero en la app GymBrOS (Seguridad).',
};

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  // Sin un factor verificado no hay código para pedir: el alta se hace en la app, no acá.
  if (data?.nextLevel !== 'aal2') {
    const enrollUrl = `${(process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')}/login?next=/seguridad/mfa`;
    return (
      <AuthFrame title="Activá el segundo factor" lead="Para entrar a la Admin necesitás un código de una app de autenticación, y todavía no lo activaste.">
        <ol className="grid list-decimal gap-2 pl-5 text-sm leading-relaxed text-white/80">
          <li>Abrí la app GymBrOS y entrá con este mismo email y contraseña.</li>
          <li>Escaneá el código QR con Google Authenticator, Authy o 1Password y escribí el código de 6 números.</li>
          <li>Volvé acá, entrá de nuevo y poné el código que te muestra la app.</li>
        </ol>
        <Button asChild variant="brand" className="mt-1">
          <a href={enrollUrl}>Activarlo en la app</a>
        </Button>
        <form action="/auth/logout" method="post">
          <Button type="submit" variant="ghost" className="w-full text-white/70">
            Ya lo activé, volver a entrar
          </Button>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Segundo factor" lead="Escribí el código de 6 números que muestra tu app de autenticación.">
      <form action="/auth/mfa" method="post" className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="code">Código</Label>
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            required
            autoFocus
            className="text-center text-xl tracking-[0.5em]"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {ERRORS[error] ?? ERRORS.code}
          </p>
        )}
        <Button type="submit" variant="brand" className="mt-1">
          Verificar
        </Button>
      </form>
    </AuthFrame>
  );
}
