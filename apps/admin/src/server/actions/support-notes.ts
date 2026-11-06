'use server';

import { revalidatePath } from 'next/cache';
import { encryptField } from '@gymbros/crypto';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

export type NoteState = { error?: string; ok?: string };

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
  const { error } = await supabase.rpc('admin_add_support_note', {
    p_gym_id: (parsed.data.gymId || null) as unknown as string,
    p_user_id: parsed.data.userId,
    p_body_encrypted: encryptField(parsed.data.body, 'support_note'),
  });
  if (error) return { error: 'No pudimos guardar la nota.' };

  revalidatePath('/usuarios');
  return { ok: 'Nota guardada.' };
}
