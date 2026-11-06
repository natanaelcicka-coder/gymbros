'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type MedicalState = { error?: string; ok?: boolean };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

export async function recordMedicalAction(_prev: MedicalState, formData: FormData): Promise<MedicalState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      memberId: z.uuid(),
      issuedOn: z.string().optional(),
      expiresOn: z.string().min(1, 'Poné el vencimiento.'),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      memberId: field(formData, 'memberId'),
      issuedOn: field(formData, 'issuedOn'),
      expiresOn: field(formData, 'expiresOn'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá las fechas.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_medical_clearance', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
    p_issued_on: (parsed.data.issuedOn || null) as unknown as string,
    p_expires_on: parsed.data.expiresOn,
    p_file_path: null as unknown as string,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel');
  return { ok: true };
}
