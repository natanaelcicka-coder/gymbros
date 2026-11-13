'use server';

import { revalidatePath } from 'next/cache';
import { cashAlertSettingsSchema } from '@gymbros/core';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type CashAlertState = { ok?: boolean; error?: string };

export async function saveCashAlertSettingsAction(
  _prev: CashAlertState,
  formData: FormData,
): Promise<CashAlertState> {
  const parsed = cashAlertSettingsSchema.safeParse({
    gymId: formData.get('gymId'),
    voidCount: formData.get('voidCount'),
    voidDays: formData.get('voidDays'),
    discountPercent: formData.get('discountPercent'),
    lateDays: formData.get('lateDays'),
  });
  if (!parsed.success) return { error: 'Revisá los valores: tienen que ser números enteros dentro del rango.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_cash_alert_settings', {
    p_gym_id: parsed.data.gymId,
    p_void_count: parsed.data.voidCount,
    p_void_days: parsed.data.voidDays,
    p_discount_percent: parsed.data.discountPercent,
    p_late_days: parsed.data.lateDays,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel/[slug]/alertas', 'page');
  return { ok: true };
}
