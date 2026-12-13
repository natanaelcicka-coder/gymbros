'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@gymbros/ui';
import { clearPhoneVerificationAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

/**
 * Solo el dueño: quita la verificación en persona que hizo este gimnasio. Sirve desde la ficha verificada por
 * error o desde la del dueño real del número (la que da "ya está verificado en otra cuenta").
 */
export function ClearPhoneVerification({ gymId, slug, memberId }: { gymId: string; slug: string; memberId: string }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(async (prev: MemberFormState, formData: FormData) => {
    const result = await clearPhoneVerificationAction(prev, formData);
    if (result.ok) setConfirming(false);
    return result;
  }, initial);
  // Al salir bien se desmonta el formulario que tenía el foco: vuelve al botón (ya montado tras el commit).
  useEffect(() => {
    if (state.ok) trigger.current?.focus();
  }, [state]);

  return (
    <div className="grid gap-2">
      {!confirming ? (
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          className="h-auto min-h-9 w-fit max-w-full whitespace-normal py-2 text-left"
          onClick={() => setConfirming(true)}
        >
          Quitar la verificación del teléfono
        </Button>
      ) : (
        <form action={action} className="grid gap-3 rounded-lg border border-destructive/40 p-3" aria-labelledby={id}>
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="memberId" value={memberId} />
          <p id={id} className="text-sm">
            Usalo si tu equipo verificó este número en una cuenta que no era la del socio.{' '}
            <strong>Se quita la verificación en persona que hizo este gimnasio</strong>, en esta ficha o en la otra
            cuenta que tiene el número. Después podés verificarlo en la cuenta correcta, con el socio presente.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Quitando…' : 'Sí, quitar la verificación'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              autoFocus
              onClick={() => {
                setConfirming(false);
                // El foco vuelve al botón que abrió la confirmación.
                requestAnimationFrame(() => trigger.current?.focus());
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && !confirming && (
        <p role="status" className="text-sm text-success">
          Listo: el número quedó sin verificar.
        </p>
      )}
    </div>
  );
}
