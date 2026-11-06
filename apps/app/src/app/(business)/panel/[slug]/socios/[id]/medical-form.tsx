'use client';

import { useActionState } from 'react';
import { recordMedicalAction, type MedicalState } from '@/server/actions/medical';

const initial: MedicalState = {};

/** Registro del apto físico (T36). La subida del archivo va en el paso siguiente. */
export function MedicalForm({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [state, action, pending] = useActionState(recordMedicalAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="memberId" value={memberId} />
      <label className="grid gap-1 text-sm">
        Emitido
        <input type="date" name="issuedOn" className="h-8 rounded-md border px-2 text-sm" />
      </label>
      <label className="grid gap-1 text-sm">
        Vence
        <input type="date" name="expiresOn" required className="h-8 rounded-md border px-2 text-sm" />
      </label>
      <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : 'Registrar apto'}
      </button>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p className="text-sm text-success">Apto registrado.</p>}
    </form>
  );
}
