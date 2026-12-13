'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { completeOnboarding, type OnboardingState } from '@/server/actions/profile';

const initial: OnboardingState = {};

export function OnboardingForm({
  next,
  termsVersion,
  privacyVersion,
  termsAccepted,
}: {
  next: string;
  termsVersion: string;
  privacyVersion: string;
  termsAccepted: boolean;
}) {
  const [state, action, pending] = useActionState(completeOnboarding, initial);

  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <Label htmlFor="displayName">Tu nombre</Label>
        <Input id="displayName" name="displayName" autoComplete="name" required maxLength={80} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="phone">Teléfono</Label>
        <Input
          id="phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          inputMode="tel"
          placeholder="11 5555 5555"
        />
        <p className="text-xs text-muted-foreground">
          Tu teléfono es obligatorio. El gimnasio lo usa para contactarte; nunca lo compartimos con otros gimnasios.
        </p>
      </div>

      <div className="grid gap-2 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" name="adult" className="mt-1 size-4" />
          <span>
            Soy mayor de 18 años.
            <span className="block text-xs text-muted-foreground">
              Por ahora la app es para mayores de edad. Si sos menor, el gimnasio te registra igual desde la recepción.
            </span>
          </span>
        </label>

        {termsAccepted ? (
          <p className="text-muted-foreground">
            Ya aceptaste los términos y la política de privacidad al crear tu cuenta (versión {termsVersion} /{' '}
            {privacyVersion}).
          </p>
        ) : (
          <label className="flex items-start gap-2">
            <input type="checkbox" name="acceptTerms" className="mt-1 size-4" />
            <span>
              Acepto los{' '}
              <Link className="underline" href="/legal/terminos" target="_blank">
                términos
              </Link>{' '}
              y la{' '}
              <Link className="underline" href="/legal/privacidad" target="_blank">
                política de privacidad
              </Link>
              .
              <span className="block text-xs text-muted-foreground">
                Versión {termsVersion} / {privacyVersion}.
              </span>
            </span>
          </label>
        )}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending}>
        {pending ? 'Guardando…' : 'Continuar'}
      </Button>
    </form>
  );
}
