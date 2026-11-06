'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

export type StaffState = { error?: string; ok?: boolean };

export async function setPlatformStaffAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = z
    .object({
      userId: z.uuid('Pegá el UUID del usuario.'),
      role: z.enum(['superadmin', 'support', 'finance', 'readonly']),
      active: z.boolean(),
    })
    .safeParse({
      userId: String(formData.get('userId') ?? ''),
      role: String(formData.get('role') ?? ''),
      active: formData.get('active') === 'on',
    });
  if (!parsed.success) return { error: 'Revisá el usuario y el rol.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_set_platform_staff', {
    p_user_id: parsed.data.userId,
    p_role: parsed.data.role,
    p_active: parsed.data.active,
  });
  if (error) return { error: 'No pudimos guardar: ' + (error.code === 'P0001' ? error.message : 'error') };

  revalidatePath('/equipo');
  return { ok: true };
}
