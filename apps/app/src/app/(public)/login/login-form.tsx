'use client';

import { useActionState, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { Button, Input, Label } from '@gymbros/ui';
import { PasswordInput } from '@/components/password-input';
import { passkeyError } from '@/lib/errors';
import { signInWithPasskey as passkeySignIn } from '@/lib/passkey';
import { createClient } from '@/lib/supabase/client';
import { signIn, signInWithGoogle, type AuthState } from '@/server/actions/auth';

const initial: AuthState = {};
const subscribeNever = () => () => {};

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(signIn, initial);
  const [googleState, googleAction, googlePending] = useActionState(signInWithGoogle, initial);
  // null en el servidor y hasta hidratar (botón deshabilitado); después, si el navegador tiene WebAuthn.
  const passkeySupported = useSyncExternalStore<boolean | null>(
    subscribeNever,
    () => Boolean(window.PublicKeyCredential),
    () => null,
  );
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [passkeyFailure, setPasskeyFailure] = useState<string | null>(null);
  const error = passkeyFailure ?? state.error ?? googleState.error;

  async function signInWithPasskey() {
    setPasskeyPending(true);
    setPasskeyFailure(null);
    const { error: failure } = await passkeySignIn(createClient().auth.passkey).catch(
      (thrown: { code?: string; name?: string }) => ({ error: thrown }),
    );
    if (failure) {
      setPasskeyPending(false);
      // Cerrar el cartel del navegador no es un error: passkeyError devuelve null y no se muestra nada.
      setPasskeyFailure(passkeyError(failure)?.message ?? null);
      return;
    }
    // La sesión ya está en la cookie: /login redirige a `next` o al inicio (y de ahí al segundo factor si le toca).
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <form action={action} onSubmit={() => setPasskeyFailure(null)} className="grid gap-3">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required inputMode="email" />
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-4">
            <Label htmlFor="password">Contraseña</Label>
            <Link className="text-sm font-medium underline underline-offset-4" href="/forgot-password">
              Olvidé mi contraseña
            </Link>
          </div>
          <PasswordInput id="password" name="password" autoComplete="current-password" required />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" variant="brand" disabled={pending}>
          {pending ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>

      <p className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-foreground/15 after:h-px after:flex-1 after:bg-foreground/15">
        o
      </p>

      <div className="grid gap-2">
        <form action={googleAction} onSubmit={() => setPasskeyFailure(null)}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="outline" className="w-full bg-card" disabled={googlePending}>
            <GoogleLogo />
            Entrar con Google
          </Button>
        </form>
        {/* Sin WebAuthn en el navegador el botón no sirve: no se muestra. */}
        {passkeySupported !== false && (
          <Button
            type="button"
            variant="outline"
            className="w-full bg-card"
            onClick={signInWithPasskey}
            disabled={passkeySupported === null || passkeyPending}
          >
            <KeyRound aria-hidden className="size-5" />
            Entrar con llave de acceso
          </Button>
        )}
      </div>
    </div>
  );
}

/** La "G" de Google en sus colores: sus pautas de marca la piden en el botón de ingreso. */
function GoogleLogo() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}
