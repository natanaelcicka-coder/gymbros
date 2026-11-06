'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type CheckinState = { error?: string; ok?: boolean };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

/** Check-in manual desde la ficha: el socio no tiene app o no puede escanear. */
export async function manualCheckinAction(_prev: CheckinState, formData: FormData): Promise<CheckinState> {
  const parsed = z.object({ gymId: z.uuid(), memberId: z.uuid(), branchId: z.string().optional() }).safeParse({
    gymId: field(formData, 'gymId'),
    memberId: field(formData, 'memberId'),
    branchId: field(formData, 'branchId'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar al socio.' };

  const supabase = await createClient();

  // Si no eligen sucursal, se usa la primera activa del gimnasio.
  let branchId = parsed.data.branchId;
  if (!branchId) {
    const { data } = await supabase
      .from('gym_branches')
      .select('id')
      .eq('gym_id', parsed.data.gymId)
      .eq('active', true)
      .order('name')
      .limit(1)
      .maybeSingle();
    branchId = data?.id;
  }
  if (!branchId) return { error: 'El gimnasio no tiene sucursales activas.' };

  const { error } = await supabase.rpc('checkin_manual', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
    p_branch_id: branchId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel');
  return { ok: true };
}
