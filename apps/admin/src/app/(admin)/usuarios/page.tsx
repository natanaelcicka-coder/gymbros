import type { Metadata } from 'next';
import Link from 'next/link';
import { blindIndex, decryptField, normalizePhone } from '@gymbros/crypto';
import { requirePlatformStaff } from '@/server/guard';
import { NoteForm } from './note-form';

export const metadata: Metadata = { title: 'Usuarios' };

type FoundUser = {
  user_id: string;
  display_name: string | null;
  email_masked: string | null;
  phone_hint: string | null;
  created_at: string;
  staff: { gym_id: string; gym_name: string; role: string }[];
  memberships: { gym_id: string; gym_name: string; status: string }[];
};

type Note = { id: string; body_encrypted: string; created_at: string; author_name: string | null };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const term = q.trim();
  const { supabase, platformRole } = await requirePlatformStaff();

  let found: FoundUser | null = null;
  let errorMessage: string | null = null;
  let notes: Note[] = [];

  if (term) {
    if (term.includes('@')) {
      const { data, error } = await supabase.rpc('admin_search_user', { p_email: term });
      if (error)
        errorMessage = error.message === 'NOT_FOUND' ? 'No encontramos a nadie con ese email.' : 'No pudimos buscar.';
      found = (data as unknown as FoundUser | null) ?? null;
    } else {
      let hmac: string | null = null;
      try {
        hmac = blindIndex(normalizePhone(term).indexKey);
      } catch {
        errorMessage = 'Ese teléfono no es válido (usá +54 9 11 … o 11 …).';
      }
      if (hmac) {
        const { data, error } = await supabase.rpc('admin_search_user', { p_phone_hmac: hmac });
        if (error)
          errorMessage =
            error.message === 'NOT_FOUND' ? 'No encontramos a nadie con ese teléfono.' : 'No pudimos buscar.';
        found = (data as unknown as FoundUser | null) ?? null;
      }
    }
  }

  if (found) {
    const { data } = await supabase.rpc('admin_list_support_notes', { p_user_id: found.user_id });
    notes = ((data as unknown as Note[] | null) ?? []).map((note) => {
      try {
        return { ...note, body_encrypted: decryptField(note.body_encrypted, 'support_note') };
      } catch {
        return { ...note, body_encrypted: '(no se pudo descifrar)' };
      }
    });
  }

  const canEdit = platformRole === 'superadmin' || platformRole === 'support';

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Usuarios</h1>
        <p className="text-sm text-muted-foreground">
          Búsqueda exacta por email o teléfono. Nunca se muestran el email completo ni el teléfono.
        </p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          Email o teléfono
          <input name="q" defaultValue={term} required className="h-8 w-72 rounded-md border px-2 text-sm" />
        </label>
        <button type="submit" className="h-8 rounded-md border px-3 text-sm">
          Buscar
        </button>
      </form>

      {errorMessage && <p className="text-sm text-destructive">{errorMessage}</p>}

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

      {found && canEdit && <NoteForm userId={found.user_id} />}

      {found && notes.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">Notas de soporte</h2>
          <ul className="grid gap-2 text-sm">
            {notes.map((note) => (
              <li key={note.id} className="grid gap-1 rounded-lg border p-3">
                <span className="whitespace-pre-wrap">{note.body_encrypted}</span>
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
