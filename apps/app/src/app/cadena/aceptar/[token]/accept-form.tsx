'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { acceptChainStaffInviteAction, type ChainState } from '@/server/actions/chains';

const initial: ChainState = {};

export function AcceptChainInviteForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptChainStaffInviteAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Aceptando…' : 'Aceptar invitación'}
      </Button>
    </form>
  );
}
