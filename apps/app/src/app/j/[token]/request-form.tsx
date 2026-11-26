'use client';

import { useActionState } from 'react';
import { Button, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { requestJoinAction, type InviteState } from '@/server/actions/invites';

const initial: InviteState = {};

export function RequestJoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(requestJoinAction, initial);

  if (state.ok) {
    return (
      <p role="status" className="text-sm">
        Listo. El gimnasio va a revisar tu pedido y te avisamos cuando te acepten.
      </p>
    );
  }

  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-3">
      <input type="hidden" name="token" value={token} />
      <div className="grid gap-1.5">
        <Label htmlFor="sharePhone" className="items-start">
          <input id="sharePhone" name="sharePhone" type="checkbox" className="mt-1 size-4" defaultChecked />
          <span>Compartir mi teléfono con el gimnasio</span>
        </Label>
        <p className="text-xs text-muted-foreground">
          Sirve para que te encuentren si ya tenés una ficha cargada. Podés desmarcarlo.
        </p>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Enviando…' : 'Pedir ingreso'}
      </Button>
    </form>
  );
}
