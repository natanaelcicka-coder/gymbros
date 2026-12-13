'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { Button, Input, Label } from '@gymbros/ui';
import { EmailSentNotice } from '@/components/email-sent-notice';
import { keepFormValues } from '@/components/keep-form-values';
import { PasswordInput } from '@/components/password-input';
import { signUp, type AuthState } from '@/server/actions/auth';

const initial: AuthState = {};

export function SignUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signUp, initial);

  if (state.notice) {
    return (
      <EmailSentNotice
        title="Revisá tu correo"
        retryHref={`/signup?next=${encodeURIComponent(next)}`}
        accountNext={next}
      >
        {state.notice}
      </EmailSentNotice>
    );
  }

  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-3">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required inputMode="email" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="password">Contraseña</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={10} />
        <p className="text-xs text-muted-foreground">Al menos 10 caracteres.</p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="acceptTerms" required className="mt-0.5 size-4 shrink-0" />
        <span>
          Acepto los{' '}
          <Link className="font-medium underline underline-offset-4" href="/legal/terminos" target="_blank">
            términos y condiciones
          </Link>{' '}
          y la{' '}
          <Link className="font-medium underline underline-offset-4" href="/legal/privacidad" target="_blank">
            política de privacidad
          </Link>
          .
        </span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="brand" disabled={pending}>
        {pending ? 'Creando…' : 'Crear cuenta'}
      </Button>
    </form>
  );
}
