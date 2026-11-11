'use server';

import { encryptField } from '@gymbros/crypto';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { SupportNote } from './user-search';

export type NoteState = { error?: string; ok?: string; note?: SupportNote };

export async function addNoteAction(_prev: NoteState, formData: FormData): Promise<NoteState> {
  const parsed = z
    .object({
      userId: z.uuid(),
      gymId: z.string().optional(),
      body: z.string().trim().min(3, 'Escribí la nota.').max(2000),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá la nota.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_add_support_note', {
    p_gym_id: (parsed.data.gymId || null) as unknown as string,
    p_user_id: parsed.data.userId,
    p_body_encrypted: encryptField(parsed.data.body, 'support_note'),
  });
  if (error) return { error: 'No pudimos guardar la nota.' };

  // La nota vuelve en claro solo a quien la acaba de escribir, para sumarla a la lista sin otra búsqueda.
  return {
    ok: 'Nota guardada.',
    note: { id: data as unknown as string, body: parsed.data.body, created_at: new Date().toISOString(), author_name: 'Vos' },
  };
}
