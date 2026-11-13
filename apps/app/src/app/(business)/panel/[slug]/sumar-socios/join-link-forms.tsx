'use client';

import { useActionState, useState } from 'react';
import { Button } from '@gymbros/ui';
import { createJoinLinkAction, type InviteState } from '@/server/actions/invites';

const initial: InviteState = {};

/** Primer QR del gimnasio. Solo aparece cuando no hay uno vigente para mostrar. */
export function GenerateJoinLink({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, action, pending] = useActionState(createJoinLinkAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <Button type="submit" variant="brand" className="w-fit" disabled={pending}>
        {pending ? 'Generando…' : 'Generar QR'}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}

/** Regenerar corta el QR anterior: se pide confirmación porque el cartel impreso deja de andar. */
export function RegenerateJoinLink({ gymId, slug }: { gymId: string; slug: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(async (prev: InviteState, formData: FormData) => {
    const result = await createJoinLinkAction(prev, formData);
    if (result.ok) setConfirming(false);
    return result;
  }, initial);

  return (
    <div className="grid gap-2">
      {!confirming ? (
        <Button type="button" variant="outline" className="w-fit" onClick={() => setConfirming(true)}>
          Regenerar QR
        </Button>
      ) : (
        <form
          action={action}
          className="grid gap-2 rounded-lg border border-destructive/40 p-3"
          aria-labelledby="regen-warning"
        >
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <p id="regen-warning" className="text-sm">
            <strong>El cartel impreso deja de funcionar</strong>, y también el link que ya compartiste. Vas a tener que
            imprimir el cartel nuevo.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Regenerando…' : 'Sí, regenerar'}
            </Button>
            <Button type="button" variant="ghost" autoFocus onClick={() => setConfirming(false)}>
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
        <p role="status" className="text-sm">
          Listo: este es el QR nuevo. Imprimí el cartel otra vez.
        </p>
      )}
    </div>
  );
}
