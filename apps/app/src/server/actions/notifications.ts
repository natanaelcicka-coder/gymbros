'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { safeNextPath } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';

export async function markAllRead(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_notifications_read', { p_ids: null as unknown as string[] });
  // Sin esto el botón no hacía nada y nadie se enteraba: va a error.tsx, que ofrece reintentar. Solo el código.
  if (error) throw new Error(`mark_notifications_read failed: ${error.code}`);
  revalidatePath('/avisos');
}

const openSchema = z.object({ id: z.string().uuid(), href: z.string().max(200) });

/** Tocar un aviso lo marca como leído y lleva a donde se resuelve. Solo rutas internas (AGENTS.md §2.11). */
export async function openNotice(formData: FormData): Promise<void> {
  const parsed = openSchema.safeParse({ id: formData.get('id'), href: formData.get('href') });
  if (!parsed.success) redirect('/avisos');
  const supabase = await createClient();
  // Si no se pudo marcar, igual se abre: el aviso queda sin leer y no se pierde nada.
  await supabase.rpc('mark_notifications_read', { p_ids: [parsed.data.id] });
  revalidatePath('/avisos');
  redirect(safeNextPath(parsed.data.href, '/avisos'));
}
