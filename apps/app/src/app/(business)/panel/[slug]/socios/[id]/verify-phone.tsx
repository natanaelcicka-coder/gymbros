'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { verifyPhoneAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

/** "Verificar teléfono (con el socio presente)": lo hace la recepción en persona (T19). */
export function VerifyPhone({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [state, action, pending] = useActionState(verifyPhoneAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="memberId" value={memberId} />
      <Button
        type="submit"
        variant="outline"
        className="h-auto min-h-9 w-fit max-w-full whitespace-normal py-2 text-left"
        disabled={pending}
      >
        {pending ? 'Verificando…' : 'Verificar teléfono (con el socio presente)'}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-success">Teléfono verificado.</p>}
    </form>
  );
}
