'use server';

import { blindIndex, decryptField, normalizePhone, rethrowConfigError } from '@gymbros/crypto';
import { z } from 'zod';
import { requirePlatformStaff } from '@/server/guard';

export type FoundUser = {
  user_id: string;
  display_name: string | null;
  email_masked: string | null;
  phone_hint: string | null;
  created_at: string;
  staff: { gym_id: string; gym_name: string; role: string }[];
  memberships: { gym_id: string; gym_name: string; status: string }[];
};

export type SupportNote = { id: string; body: string; created_at: string; author_name: string | null };

export type UserSearchState = {
  error?: string;
  found?: FoundUser;
  notes?: SupportNote[];
  /** Las notas no se pudieron leer: no es lo mismo que «no hay notas». */
  notesFailed?: boolean;
  searchedAt?: number;
};

type NoteRow = { id: string; body_encrypted: string; created_at: string; author_name: string | null };

/**
 * Búsqueda exacta por email o teléfono. Va por POST (Server Action): con un formulario GET el email
 * o el teléfono quedaban en la URL, el historial y los logs de Vercel y Cloudflare (AGENTS.md §2.6).
 */
export async function searchUserAction(_prev: UserSearchState, formData: FormData): Promise<UserSearchState> {
  const parsed = z.object({ q: z.string().trim().min(3).max(120) }).safeParse({ q: formData.get('q') });
  if (!parsed.success) return { error: 'Escribí un email o un teléfono.' };
  const term = parsed.data.q;

  const { supabase } = await requirePlatformStaff();

  let args: { p_email?: string; p_phone_hmac?: string };
  if (term.includes('@')) {
    args = { p_email: term };
  } else {
    try {
      args = { p_phone_hmac: blindIndex(normalizePhone(term).indexKey) };
    } catch (error) {
      rethrowConfigError(error);
      return { error: 'Ese teléfono no es válido (usá +54 9 11 … o 11 …).' };
    }
  }

  const { data, error } = await supabase.rpc('admin_search_user', args);
  if (error) {
    if (error.message !== 'NOT_FOUND') return { error: 'No pudimos buscar.' };
    return {
      error: args.p_email ? 'No encontramos a nadie con ese email.' : 'No encontramos a nadie con ese teléfono.',
    };
  }
  const found = data as unknown as FoundUser;

  const { data: noteRows, error: notesError } = await supabase.rpc('admin_list_support_notes', {
    p_user_id: found.user_id,
  });
  const notes = ((noteRows as unknown as NoteRow[] | null) ?? []).map((note) => {
    let body: string;
    try {
      body = decryptField(note.body_encrypted, 'support_note');
    } catch {
      body = '(no se pudo descifrar)';
    }
    return { id: note.id, body, created_at: note.created_at, author_name: note.author_name };
  });

  return { found, notes, notesFailed: !!notesError, searchedAt: Date.now() };
}
