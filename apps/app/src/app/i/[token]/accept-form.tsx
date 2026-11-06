'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { acceptMemberInviteAction, type InviteState } from '@/server/actions/invites';

const initial: InviteState = {};

export function AcceptMemberInvite({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptMemberInviteAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Vinculando…' : 'Aceptar'}
      </Button>
    </form>
  );
}
