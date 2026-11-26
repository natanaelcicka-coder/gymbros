'use client';

import { useActionState, useId, useRef, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { unlinkMemberAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

/** Solo el dueño: saca la cuenta de la app de la ficha. Se confirma porque esa persona deja de ver la ficha. */
export function UnlinkMember({
  gymId,
  slug,
  memberId,
  linked,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  linked: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(async (prev: MemberFormState, formData: FormData) => {
    const result = await unlinkMemberAction(prev, formData);
    if (result.ok) setConfirming(false);
    return result;
  }, initial);

  // Se queda montado después de desvincular para mostrar el aviso de listo; si la ficha se vuelve a vincular
  // sin recargar, el aviso ya no vale y vuelve el botón.
  const done = Boolean(state.ok) && !linked;
  if (!linked && !done) return null;

  return (
    <div className="grid gap-2">
      {done ? (
        <p role="status" className="text-sm">
          Listo: la ficha quedó sin cuenta en la app. Para vincular al socio, mandale su invitación personal (si la
          ficha está archivada, primero reactivala).
        </p>
      ) : !confirming ? (
        <>
          <Button ref={trigger} type="button" variant="outline" className="w-fit" onClick={() => setConfirming(true)}>
            Desvincular la cuenta de la app
          </Button>
          <p className="text-xs text-muted-foreground">Usalo si la cuenta que tiene esta ficha no es la del socio.</p>
        </>
      ) : (
        <form action={action} className="grid gap-3 rounded-lg border border-destructive/40 p-3" aria-labelledby={id}>
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="memberId" value={memberId} />
          <p id={id} className="text-sm">
            <strong>Esa cuenta deja de ver esta ficha</strong> (pagos, cuotas e ingresos) y ya no la usa para entrar. La
            ficha queda con toda su historia, sin cuenta. Si el teléfono de la ficha es el de esa cuenta, también se
            borra: después cargá el del socio.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-reason`}>Motivo (opcional)</Label>
            <Input id={`${id}-reason`} name="reason" maxLength={300} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Desvinculando…' : 'Sí, desvincular'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              autoFocus
              onClick={() => {
                setConfirming(false);
                // El foco vuelve al botón que abrió la confirmación (si no, cae al principio de la página).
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
    </div>
  );
}
