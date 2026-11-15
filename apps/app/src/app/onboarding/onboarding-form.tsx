'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { isOwnerOnboarding } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { completeOnboarding, type OnboardingState } from '@/server/actions/profile';

const initial: OnboardingState = {};

const SEXES = [
  { value: 'female', label: 'Femenino' },
  { value: 'male', label: 'Masculino' },
];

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
    <form action={action} className="grid gap-4">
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

      {/* El dueño que sigue a crear su gimnasio no la elige acá: se le pregunta al abrir Mi progreso. */}
      {!isOwnerOnboarding(next) && (
        <fieldset className="grid gap-1.5" aria-describedby="sex-help">
          <legend className="mb-1.5 text-sm font-medium">Tu figura</legend>
          {/* El radio nativo queda visible: el elegido se ve por el punto y el peso, no solo por el color del borde. */}
          <div className="grid grid-cols-2 gap-2">
            {SEXES.map((sex) => (
              <label
                key={sex.value}
                className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm text-card-foreground has-[:checked]:border-primary has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
              >
                <input type="radio" name="sex" value={sex.value} required className="size-5 shrink-0 accent-primary" />
                {sex.label}
              </label>
            ))}
          </div>
          <p id="sex-help" className="text-xs text-muted-foreground">
            Lo usamos para armar tu figura 3D en Mi progreso. Solo lo ves vos y no se puede cambiar después.
          </p>
        </fieldset>
      )}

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
