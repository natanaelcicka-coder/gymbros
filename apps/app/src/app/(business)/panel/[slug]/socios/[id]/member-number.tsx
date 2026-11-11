'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { formatMemberNumber } from '@gymbros/core';
import { setMemberNumberAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

/** N° de socio con "Cambiar" para el dueño (T60). */
export function MemberNumber({
  gymId,
  slug,
  memberId,
  number,
  canChange,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  number: number;
  canChange: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(setMemberNumberAction, initial);

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">N° de socio:</span>
        <span className="font-mono font-semibold">{formatMemberNumber(number)}</span>
        {canChange && !open && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
            Cambiar
          </Button>
        )}
      </div>
      {canChange && open && (
        <form action={action} className="grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="memberId" value={memberId} />
          <div className="grid gap-1">
            <Label htmlFor="member-number">Número nuevo</Label>
            <Input id="member-number" name="number" inputMode="numeric" defaultValue={String(number)} required />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="member-number-reason">Motivo</Label>
            <Input id="member-number-reason" name="reason" placeholder="Ej.: el número que tenía en papel" required />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Guardando…' : 'Guardar'}
          </Button>
          {state.error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-3">
              {state.error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
