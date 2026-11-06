'use client';

import { useActionState } from 'react';
import { addNoteAction, type NoteState } from '@/server/actions/support-notes';

const initial: NoteState = {};

export function NoteForm({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState(addNoteAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3">
      <input type="hidden" name="userId" value={userId} />
      <label className="grid gap-1 text-sm">
        Nota de soporte (queda cifrada)
        <textarea
          name="body"
          required
          minLength={3}
          maxLength={2000}
          rows={3}
          className="rounded-md border px-2 py-1 text-sm"
        />
      </label>
      <button type="submit" disabled={pending} className="h-8 w-fit rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : 'Agregar nota'}
      </button>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p className="text-sm text-success">{state.ok}</p>}
    </form>
  );
}
