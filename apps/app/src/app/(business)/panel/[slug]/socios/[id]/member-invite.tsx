'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { createMemberInviteAction, type InviteState } from '@/server/actions/invites';

const initial: InviteState = {};

/** Invitación personal para que el socio se vincule a su ficha (T17). */
export function MemberInvite({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [state, action, pending] = useActionState(createMemberInviteAction, initial);

  return (
    <div className="grid gap-2">
      <form action={action} className="w-fit">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="memberId" value={memberId} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? 'Generando…' : 'Invitar a la app'}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && state.path && (
        <div className="grid gap-2 rounded-lg border p-3">
          <p className="text-sm">Que escanee este código (vence en 7 días):</p>
          {state.qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={state.qr} alt="Código QR de la invitación" width={220} height={220} />
          )}
          <div className="text-xs">
            <p className="text-muted-foreground">O mandale este link:</p>
            <code className="break-all font-mono">{state.path}</code>
          </div>
        </div>
      )}
    </div>
  );
}
