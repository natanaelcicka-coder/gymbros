'use server';

import { revalidatePath } from 'next/cache';
import { ownerReportFrequencySchema, ownerReportSubscriptionSchema } from '@gymbros/core';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type OwnerReportState = { ok?: boolean; error?: string };

export async function saveReportFrequencyAction(
  _prev: OwnerReportState,
  formData: FormData,
): Promise<OwnerReportState> {
  const parsed = ownerReportFrequencySchema.safeParse({
    gymId: formData.get('gymId'),
    frequency: formData.get('frequency'),
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_owner_report_frequency', {
    p_gym_id: parsed.data.gymId,
    p_frequency: parsed.data.frequency,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel/[slug]/reportes/informe', 'page');
  return { ok: true };
}

export async function saveReportSubscriptionAction(
  _prev: OwnerReportState,
  formData: FormData,
): Promise<OwnerReportState> {
  const parsed = ownerReportSubscriptionSchema.safeParse({
    gymId: formData.get('gymId'),
    enabled: formData.get('enabled') === 'on',
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_owner_report_subscription', {
    p_gym_id: parsed.data.gymId,
    p_enabled: parsed.data.enabled,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel/[slug]/reportes/informe', 'page');
  return { ok: true };
}
