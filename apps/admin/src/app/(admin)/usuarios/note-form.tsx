'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { OkIcon } from '@/components/status-icons';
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
    <form ref={formRef} action={action} className="grid gap-3 rounded-2xl border bg-muted/50 p-4">
      <input type="hidden" name="userId" value={userId} />
      <label className="grid gap-1.5 text-sm font-semibold">
        Nota de soporte (queda cifrada)
        <textarea
          name="body"
          required
          minLength={3}
          maxLength={2000}
          rows={3}
          aria-describedby="note-help"
          className="rounded-xl border border-input bg-card px-3 py-2 text-base font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring md:text-sm"
        />
      </label>
      <p id="note-help" className="-mt-1 text-xs text-muted-foreground">
        Entre 3 y 2.000 caracteres. No anotes datos de salud ni contraseñas.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5 font-semibold">
          {pending ? 'Guardando…' : 'Agregar nota'}
        </Button>
        {state.ok && (
          <p role="status" className="flex items-center gap-1.5 text-sm font-semibold">
            <OkIcon className="size-4 text-success" />
            {state.ok}
          </p>
        )}
      </div>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
    </form>
  );
}
