'use server';

import { revalidatePath } from 'next/cache';
import { roadmapOptionSchema } from '@gymbros/core';
import { encryptField } from '@gymbros/crypto';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type RoadmapState = { error?: string; ok?: string };

/** Crea (sin id) o edita una opción de "Qué construimos después". */
export async function saveOptionAction(_prev: RoadmapState, formData: FormData): Promise<RoadmapState> {
  const parsed = roadmapOptionSchema.safeParse({
    id: formData.get('id') ?? '',
    title: formData.get('title'),
    description: formData.get('description') ?? '',
    active: formData.get('active') === 'on',
    reason: formData.get('reason'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const { id, title, description, active, reason } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_save_roadmap_option', {
    p_id: id as unknown as string,
    p_title: title,
    p_description: description as unknown as string,
    p_active: active,
    // Texto libre del staff: viaja y se guarda cifrado (D13).
    p_reason: encryptField(reason, 'staff_text'),
  });
  if (error)
    return {
      error: toUserError(error, 'No pudimos guardar la opción.', {
        NOT_FOUND: 'No encontramos esa opción.',
        FORBIDDEN: 'Solo un superadmin carga las opciones.',
      }),
    };

  revalidatePath('/votos');
  return { ok: id ? 'Opción guardada.' : 'Opción creada.' };
}
