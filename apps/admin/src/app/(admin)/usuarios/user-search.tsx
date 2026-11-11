'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { searchUserAction, type SupportNote, type UserSearchState } from '@/server/actions/user-search';
import { NoteForm } from './note-form';

const initial: UserSearchState = {};

export function UserSearch({ canEdit }: { canEdit: boolean }) {
  const [state, action, pending] = useActionState(searchUserAction, initial);
  // Las notas nuevas se suman acá; una búsqueda nueva (searchedAt distinto) arranca de cero.
  const [added, setAdded] = useState<{ searchedAt?: number; notes: SupportNote[] }>({ notes: [] });
  const extra = added.searchedAt === state.searchedAt ? added.notes : [];
  const notes = [...extra, ...(state.notes ?? [])];
  const found = state.found;

  return (
    <div className="grid gap-6">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          Email o teléfono
          <input name="q" required autoComplete="off" className="h-8 w-72 rounded-md border px-2 text-sm" />
        </label>
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
          {pending ? 'Buscando…' : 'Buscar'}
        </button>
      </form>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      {found && (
        <section className="grid gap-2 text-sm">
          <h2 className="text-lg font-medium">{found.display_name ?? 'Sin nombre'}</h2>
          <p className="text-muted-foreground">
            {found.email_masked ?? 'sin email'} · {found.phone_hint ? `•••• ${found.phone_hint}` : 'sin teléfono'} ·
            alta {new Date(found.created_at).toLocaleDateString('es-AR')}
          </p>
          {found.staff.length > 0 && (
            <p>
              Equipo:{' '}
              {found.staff.map((row) => (
                <Link key={row.gym_id + row.role} className="underline" href={`/gimnasios/${row.gym_id}`}>
                  {row.gym_name} ({row.role})
                </Link>
              ))}
            </p>
          )}
          {found.memberships.length > 0 && <p>Socios: {found.memberships.map((row) => row.gym_name).join(', ')}</p>}
        </section>
      )}

      {found && canEdit && (
        <NoteForm
          key={found.user_id}
          userId={found.user_id}
          onAdded={(note) =>
            setAdded((prev) => ({
              searchedAt: state.searchedAt,
              notes: [note, ...(prev.searchedAt === state.searchedAt ? prev.notes : [])],
            }))
          }
        />
      )}

      {found && notes.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">Notas de soporte</h2>
          <ul className="grid gap-2 text-sm">
            {notes.map((note) => (
              <li key={note.id} className="grid gap-1 rounded-lg border p-3">
                <span className="whitespace-pre-wrap">{note.body}</span>
                <span className="text-xs text-muted-foreground">
                  {note.author_name ?? 'Equipo'} · {new Date(note.created_at).toLocaleString('es-AR')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
