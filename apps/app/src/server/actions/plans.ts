'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { gymToday, toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type PlanState = {
  error?: string;
  ok?: boolean;
  preview?: { plan_id: string; plan_name: string; old_amount: string; new_amount: string }[];
  // Lo que se usó en la vista previa: el formulario de confirmación lo reenvía tal cual.
  params?: { percent: string; roundTo: string; validFrom: string };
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
    p_valid_from: gymToday(),
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/planes`);
  return { ok: true };
}

const increaseSchema = z.object({
  gymId: z.uuid({ error: 'Revisá los datos.' }),
  slug: z.string(),
  planIds: z
    .array(z.uuid({ error: 'Revisá los datos.' }))
    .min(1, 'Elegí al menos un plan.')
    .max(100),
  percent: z.coerce
    .number({ error: 'Escribí el porcentaje, por ejemplo 8.' })
    .min(-50, 'El porcentaje va de -50 a 300.')
    .max(300, 'El porcentaje va de -50 a 300.'),
  roundTo: z.coerce.number({ error: 'Elegí el redondeo.' }).int().positive().max(100000),
  validFrom: z.iso.date('Elegí desde cuándo.'),
});

function parseIncrease(formData: FormData) {
  return increaseSchema.safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    planIds: formData.getAll('planIds').map(String).filter(Boolean),
    // El porcentaje es un número de interfaz, no plata: la base calcula los precios.
    percent: field(formData, 'percent').replace(',', '.') || 'x',
    roundTo: field(formData, 'roundTo') || '1',
    validFrom: field(formData, 'validFrom'),
  });
}

export async function previewIncreaseAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = parseIncrease(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('preview_price_increase', {
    p_gym_id: parsed.data.gymId,
    p_plan_ids: parsed.data.planIds,
    p_percent: parsed.data.percent,
    p_valid_from: parsed.data.validFrom,
    p_round_to: parsed.data.roundTo,
  });
  if (error) return { error: toUserError(error).message };

  return {
    preview: data as unknown as PlanState['preview'],
    params: {
      percent: String(parsed.data.percent),
      roundTo: String(parsed.data.roundTo),
      validFrom: parsed.data.validFrom,
    },
  };
}

export async function scheduleIncreaseAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = parseIncrease(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('schedule_price_increase', {
    p_gym_id: parsed.data.gymId,
    p_plan_ids: parsed.data.planIds,
    p_percent: parsed.data.percent,
    p_valid_from: parsed.data.validFrom,
    p_round_to: parsed.data.roundTo,
    p_notify: formData.get('notify') === 'on',
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/planes`);
  return { ok: true };
}
