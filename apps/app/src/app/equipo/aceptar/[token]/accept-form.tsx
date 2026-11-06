'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { acceptInviteAction, type StaffState } from '@/server/actions/staff';

const initial: StaffState = {};

export function AcceptInviteForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptInviteAction, initial);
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
