'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type PlanState = {
  error?: string;
  ok?: boolean;
  preview?: { plan_id: string; plan_name: string; old_amount: string; new_amount: string }[];
};

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

export async function createPlanAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      name: z.string().trim().min(1, 'Poné un nombre.').max(80),
      periodUnit: z.enum(['month', 'week', 'day']),
      periodCount: z.coerce.number().int().min(1).max(365),
      anchor: z.enum(['start_date', 'fixed_day']),
      fixedDay: z.string().optional(),
      amount: z.string().trim(),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      name: field(formData, 'name'),
      periodUnit: field(formData, 'periodUnit'),
      periodCount: field(formData, 'periodCount'),
      anchor: field(formData, 'anchor'),
      fixedDay: field(formData, 'fixedDay'),
      amount: field(formData, 'amount'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  let amount: string;
  try {
    amount = toAmountString(parsed.data.amount);
  } catch {
    return { error: 'Revisá el precio.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_gym_plan', {
    p_gym_id: parsed.data.gymId,
    p_name: parsed.data.name,
    p_description: '',
    p_period_unit: parsed.data.periodUnit,
    p_period_count: parsed.data.periodCount,
    p_billing_anchor: parsed.data.anchor,
    p_fixed_day: (parsed.data.anchor === 'fixed_day' ? Number(parsed.data.fixedDay ?? 0) : null) as unknown as number,
    p_amount: amount as unknown as number,
    p_valid_from: new Date().toISOString().slice(0, 10),
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/planes`);
  return { ok: true };
}

export async function previewIncreaseAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const gymId = field(formData, 'gymId');
  const percent = Number(field(formData, 'percent').replace(',', '.'));
  const roundTo = Number(field(formData, 'roundTo') || '1');
  const from = field(formData, 'validFrom');
  const planIds = formData.getAll('planIds').map(String).filter(Boolean);
  if (!gymId || planIds.length === 0) return { error: 'Elegí al menos un plan.' };
  if (!Number.isFinite(percent) || percent < -50 || percent > 300) return { error: 'El porcentaje va de -50 a 300.' };
  if (!from) return { error: 'Elegí desde cuándo.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('preview_price_increase', {
    p_gym_id: gymId,
    p_plan_ids: planIds,
    p_percent: percent,
    p_valid_from: from,
    p_round_to: roundTo,
  });
  if (error) return { error: toUserError(error).message };

  return { preview: data as unknown as PlanState['preview'] };
}

export async function scheduleIncreaseAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const gymId = field(formData, 'gymId');
  const slug = field(formData, 'slug');
  const percent = Number(field(formData, 'percent').replace(',', '.'));
  const roundTo = Number(field(formData, 'roundTo') || '1');
  const from = field(formData, 'validFrom');
  const planIds = formData.getAll('planIds').map(String).filter(Boolean);
  if (!gymId || planIds.length === 0 || !from) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('schedule_price_increase', {
    p_gym_id: gymId,
    p_plan_ids: planIds,
    p_percent: percent,
    p_valid_from: from,
    p_round_to: roundTo,
    p_notify: formData.get('notify') === 'on',
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${slug}/planes`);
  return { ok: true };
}
