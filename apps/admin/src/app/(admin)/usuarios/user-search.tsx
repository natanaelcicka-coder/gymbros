'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { formatDateTime } from '@gymbros/core';
import { EmptyState, Notice, Panel, SearchBar } from '@/components/admin-ui';
import { BuildingIcon, SearchIcon, UsersIcon } from '@/components/status-icons';
import { searchUserAction, type SupportNote, type UserSearchState } from '@/server/actions/user-search';
import { NoteForm } from './note-form';

const initial: UserSearchState = {};

const GYM_ROLE: Record<string, string> = { owner: 'Dueño', reception: 'Recepción', trainer: 'Entrenador' };

export function UserSearch({ canEdit }: { canEdit: boolean }) {
  const [state, action, pending] = useActionState(searchUserAction, initial);
  // Las notas nuevas se suman acá; una búsqueda nueva (searchedAt distinto) arranca de cero.
  const [added, setAdded] = useState<{ searchedAt?: number; notes: SupportNote[] }>({ notes: [] });
  const extra = added.searchedAt === state.searchedAt ? added.notes : [];
  const notes = [...extra, ...(state.notes ?? [])];
  const found = state.found;

  return (
    <div className="grid gap-6">
      <Panel title="Buscar una persona" description="Escribí el email completo o el teléfono (+54 9 11 … o 11 …).">
        <SearchBar
          action={action}
          name="q"
          required
          autoComplete="off"
          label="Email o teléfono"
          placeholder="nombre@mail.com"
          pending={pending}
          buttonLabel={pending ? 'Buscando…' : 'Buscar'}
        />
      </Panel>

      {state.error && (
        <div role="alert">
          <Notice tone="warning">{state.error}</Notice>
        </div>
      )}

      {!found && !state.error && (
        <EmptyState icon={<SearchIcon />} title="Buscá a alguien para ver su ficha">
          Por privacidad no hay una lista de usuarios: con el email o el teléfono exacto te mostramos solo lo justo para
          ayudar.
        </EmptyState>
      )}

      {found && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <section className="grid min-w-0 content-start gap-5 rounded-3xl border bg-card p-5">
            <div className="flex items-center gap-4">
              <span
                aria-hidden
                className="grid size-14 shrink-0 place-items-center rounded-full bg-[#0b0b0b] text-xl font-black text-brand"
              >
                {(found.display_name ?? '?').trim().charAt(0).toUpperCase() || '?'}
              </span>
              <div className="grid min-w-0 gap-0.5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-highlight">Ficha</p>
                <h2 className="break-words text-xl font-black tracking-tight">{found.display_name ?? 'Sin nombre'}</h2>
              </div>
            </div>

            {/* El email va a lo ancho: en tres columnas no entra y quedaba cortado. */}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[
                ['Email', found.email_masked ?? 'sin email'],
                ['Teléfono', found.phone_hint ? `•••• ${found.phone_hint}` : 'sin teléfono'],
                [
                  'Alta',
                  new Date(found.created_at).toLocaleDateString('es-AR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    timeZone: 'America/Argentina/Buenos_Aires',
                  }),
                ],
              ].map(([term, value]) => (
                <div
                  key={term}
                  className={`grid min-w-0 gap-0.5 rounded-2xl bg-muted px-3 py-2.5 ${term === 'Email' ? 'sm:col-span-2' : ''}`}
                >
                  <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{term}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="grid gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <BuildingIcon className="size-4" /> Equipo
              </h3>
              {found.staff.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {found.staff.map((row) => (
                    <li key={row.gym_id + row.role}>
                      <Link
                        href={`/gimnasios/${row.gym_id}`}
                        className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {row.gym_name}
                        <span className="rounded-full bg-[#0b0b0b] px-2 py-0.5 text-xs font-bold text-brand">
                          {GYM_ROLE[row.role] ?? row.role}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No trabaja en ningún gimnasio.</p>
              )}
            </div>

            <div className="grid gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <UsersIcon className="size-4" /> Socios
              </h3>
              {found.memberships.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {found.memberships.map((row) => (
                    <li key={row.gym_id} className="rounded-full bg-secondary px-3 py-1.5 text-sm font-medium">
                      {row.gym_name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No es socio de ningún gimnasio.</p>
              )}
            </div>
          </section>

          <Panel
            title="Notas de soporte"
            description="Lo que el equipo anotó sobre esta persona, de la más nueva a la más vieja."
          >
            {canEdit && (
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
            {notes.length > 0 ? (
              <ol className="grid gap-4 border-l-2 border-border pl-5">
                {notes.map((note) => (
                  <li key={note.id} className="relative grid gap-1 text-sm">
                    <span
                      aria-hidden
                      className="absolute -left-[calc(1.25rem+7px)] top-1 size-3 rounded-full border-2 border-[#0b0b0b] bg-brand"
                    />
                    <span className="text-xs font-semibold text-muted-foreground">
                      {note.author_name ?? 'Equipo'} · {formatDateTime(note.created_at)}
                    </span>
                    <span className="whitespace-pre-wrap break-words rounded-2xl bg-muted px-3.5 py-2.5">
                      {note.body}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              !state.notesFailed && (
                <p className="text-sm text-muted-foreground">Todavía no hay notas para esta persona.</p>
              )
            )}
            {state.notesFailed && (
              <div role="alert">
                <Notice tone="warning">
                  No pudimos traer las notas de esta persona. Volvé a buscarla en un momento.
                </Notice>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
