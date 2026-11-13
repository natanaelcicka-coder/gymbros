'use server';

import { z } from 'zod';
import { slugify } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import type { HandleCheck } from '@/lib/gym-handle';

const checkSchema = z.object({
  slug: z.string().max(100),
  city: z.string().max(60).optional(),
});

/** ¿Está libre el @? Sin sesión corre como anon: /empezar lo usa antes de crear la cuenta. */
export async function checkGymHandleAction(input: { slug: string; city?: string }): Promise<HandleCheck | null> {
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return null;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('check_gym_handle', {
    p_slug: parsed.data.slug,
    p_city: parsed.data.city ? slugify(parsed.data.city) : undefined,
  });
  // Si falla la consulta no se bloquea a nadie: create_gym vuelve a validar el @ al crear.
  if (error || !data) return null;
  return data as HandleCheck;
}
