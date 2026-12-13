'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';

type InviteState = { error?: string };

export function AcceptInviteForm({
  token,
  acceptAction,
}: {
  token: string;
  acceptAction: (prev: InviteState, data: FormData) => Promise<InviteState>;
}) {
  const [state, action, pending] = useActionState(acceptAction, {});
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
