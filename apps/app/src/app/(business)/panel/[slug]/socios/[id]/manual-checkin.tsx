'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { manualCheckinAction, type CheckinState } from '@/server/actions/checkin';

const initial: CheckinState = {};

export function ManualCheckin({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [state, action, pending] = useActionState(manualCheckinAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="memberId" value={memberId} />
      <Button type="submit" variant="outline" className="w-full max-md:rounded-full md:w-fit" disabled={pending}>
        {pending ? 'Registrando…' : 'Check-in manual'}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-success">Ingreso registrado.</p>}
    </form>
  );
}
