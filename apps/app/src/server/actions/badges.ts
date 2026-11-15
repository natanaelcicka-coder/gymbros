'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const seenSchema = z.object({ gymId: z.string().uuid(), ids: z.array(z.string().uuid()).min(1).max(50) });

/** Cerrar el festejo marca esas insignias como vistas. Si falla, vuelven a festejarse la próxima vez: no se pierde nada. */
export async function markBadgesSeenAction(gymId: string, ids: string[]): Promise<void> {
  const parsed = seenSchema.safeParse({ gymId, ids });
  if (!parsed.success) return;
  const supabase = await createClient();
  await supabase.rpc('mark_badges_seen', { p_gym_id: parsed.data.gymId, p_ids: parsed.data.ids });
}
