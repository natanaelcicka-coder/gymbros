'use client';

import { useActionState, useEffect, useRef } from 'react';
import type { SupportNote } from '@/server/actions/user-search';
import { addNoteAction, type NoteState } from '@/server/actions/support-notes';

const initial: NoteState = {};

export function NoteForm({ userId, onAdded }: { userId: string; onAdded: (note: SupportNote) => void }) {
  const [state, action, pending] = useActionState(addNoteAction, initial);
  const formRef = useRef<HTMLFormElement>(null);
  const lastNote = useRef<string | undefined>(undefined);

  // La lista vive en el cliente (la búsqueda va por POST): la nota recién guardada se suma a mano.
  useEffect(() => {
    if (state.note && state.note.id !== lastNote.current) {
      lastNote.current = state.note.id;
      onAdded(state.note);
      formRef.current?.reset();
    }
  }, [state.note, onAdded]);

  return (
    <form ref={formRef} action={action} className="grid gap-2 rounded-lg border p-3">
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
