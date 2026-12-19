'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { gymToday, monthsBefore, toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';

export type PlanState = {
  error?: string;
  ok?: boolean;
  preview?: { plan_id: string; plan_name: string; old_amount: string; new_amount: string }[];
  // Lo que se usó en la vista previa: el formulario de confirmación lo reenvía tal cual.
  params?: { percent: string; roundTo: string; validFrom: string };
};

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
    // 3 meses atrás (lo máximo que create_membership acepta): un plan nuevo sirve para altas e importaciones atrasadas.
    p_valid_from: monthsBefore(gymToday(), 3),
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

const planRowSchema = z.object({
  gymId: z.uuid({ error: 'Revisá los datos.' }),
  planId: z.uuid({ error: 'Revisá los datos.' }),
  slug: z.string(),
  intent: z.enum(['activate', 'deactivate', 'delete']),
});

/** Activar, desactivar o borrar un plan desde la fila de la tabla. */
export async function planRowAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = planRowSchema.safeParse({
    gymId: field(formData, 'gymId'),
    planId: field(formData, 'planId'),
    slug: field(formData, 'slug'),
    intent: field(formData, 'intent'),
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const { gymId, planId, slug, intent } = parsed.data;

  const supabase = await createClient();
  if (intent === 'delete') {
    const { error } = await supabase.rpc('delete_gym_plan', { p_gym_id: gymId, p_plan_id: planId });
    if (error) return { error: toUserError(error).message };
  } else {
    // update_gym_plan reescribe nombre y descripción. Se leen ahora: los de la pestaña pueden ser viejos y
    // pisarían un cambio hecho en otra.
    const { data: plan } = await supabase
      .from('gym_plans')
      .select('name, description')
      .eq('gym_id', gymId)
      .eq('id', planId)
      .maybeSingle();
    if (!plan) return { error: 'No encontramos ese plan. Recargá la página.' };
    const { error } = await supabase.rpc('update_gym_plan', {
      p_gym_id: gymId,
      p_plan_id: planId,
      p_name: plan.name,
      p_description: plan.description ?? '',
      p_active: intent === 'activate',
    });
    if (error) return { error: toUserError(error).message };
  }

  revalidatePath(`/panel/${slug}/planes`);
  return { ok: true };
}

export type MoveState = { error?: string; message?: string; allMoved?: boolean };

const moveSchema = z
  .object({
    gymId: z.uuid({ error: 'Revisá los datos.' }),
    slug: z.string(),
    fromPlanId: z.uuid({ error: 'Revisá los datos.' }),
    toPlanId: z.uuid({ error: 'Elegí el plan nuevo.' }),
  })
  .refine((d) => d.fromPlanId !== d.toPlanId, { error: 'Elegí un plan distinto del actual.' });

type MoveResult = { moved: number; skipped_paused: number; skipped_cancelling: number; skipped_duplicate: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Pasa los socios activos de un plan a otro; rige desde la próxima cuota de cada uno. */
export async function movePlanMembersAction(_prev: MoveState, formData: FormData): Promise<MoveState> {
  const parsed = moveSchema.safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    fromPlanId: field(formData, 'planId'),
    toPlanId: field(formData, 'toPlanId'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('move_plan_members', {
    p_gym_id: parsed.data.gymId,
    p_from_plan_id: parsed.data.fromPlanId,
    p_to_plan_id: parsed.data.toPlanId,
  });
  if (error) return { error: toUserError(error).message };

  const r = data as unknown as MoveResult;
  const skipped = r.skipped_paused + r.skipped_cancelling + r.skipped_duplicate;
  const reasons = [
    r.skipped_paused && `${r.skipped_paused} en pausa o con pase libre`,
    r.skipped_cancelling && `${r.skipped_cancelling} con baja programada`,
    r.skipped_duplicate &&
      `${r.skipped_duplicate} que ya ${r.skipped_duplicate === 1 ? 'estaba' : 'estaban'} en ese plan`,
  ].filter(Boolean);
  let message = r.moved > 0 ? `Listo: pasaste ${plural(r.moved, 'socio', 'socios')}.` : 'No pasaste a ningún socio.';
  if (skipped > 0) {
    message += ` ${skipped} ${skipped === 1 ? 'quedó como estaba' : 'quedaron como estaban'} (${reasons.join(', ')}).`;
  }

  revalidatePath(`/panel/${parsed.data.slug}/planes`);
  return { message, allMoved: r.moved > 0 && skipped === 0 };
}

const editSchema = z.object({
  gymId: z.uuid({ error: 'Revisá los datos.' }),
  planId: z.uuid({ error: 'Revisá los datos.' }),
  slug: z.string(),
  name: z.string().trim().min(1, 'Poné un nombre.').max(80, 'El nombre va hasta 80 letras.'),
  description: z.string().max(500, 'La descripción va hasta 500 letras.'),
  periodUnit: z.enum(['month', 'week', 'day'], { error: 'Elegí el período.' }),
  periodCount: z.coerce
    .number({ error: 'Escribí cada cuánto se cobra.' })
    .int('Escribí un número entero.')
    .min(1, 'La cantidad va de 1 a 365.')
    .max(365, 'La cantidad va de 1 a 365.'),
});

/** Nombre, descripción y duración de un plan (la duración solo si nunca tuvo socios: lo controla la base). */
export async function editPlanAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = editSchema.safeParse({
    gymId: field(formData, 'gymId'),
    planId: field(formData, 'planId'),
    slug: field(formData, 'slug'),
    name: field(formData, 'name'),
    description: field(formData, 'description') ?? '',
    periodUnit: field(formData, 'periodUnit'),
    periodCount: field(formData, 'periodCount'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const { gymId, planId, slug, name, description, periodUnit, periodCount } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_gym_plan', {
    p_gym_id: gymId,
    p_plan_id: planId,
    p_name: name,
    p_description: description,
    p_period_unit: periodUnit,
    p_period_count: periodCount,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${slug}/planes`);
  return { ok: true };
}

const priceSchema = z.object({
  gymId: z.uuid({ error: 'Revisá los datos.' }),
  planId: z.uuid({ error: 'Revisá los datos.' }),
  slug: z.string(),
  amount: z.string().trim().min(1, 'Escribí el precio nuevo.'),
});

/** Precio nuevo desde hoy, para cualquier plan del gimnasio. Los precios no se editan: se agrega uno con fecha. */
export async function setPlanPriceAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = priceSchema.safeParse({
    gymId: field(formData, 'gymId'),
    planId: field(formData, 'planId'),
    slug: field(formData, 'slug'),
    amount: field(formData, 'amount'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  let amount: string;
  try {
    amount = toAmountString(parsed.data.amount);
  } catch {
    return { error: 'Revisá el precio: por ejemplo 15000 o 15.000,50.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_plan_price', {
    p_gym_id: parsed.data.gymId,
    p_plan_id: parsed.data.planId,
    p_amount: amount as unknown as number,
    p_valid_from: gymToday(),
  });
  if (error) {
    const userError = toUserError(error);
    // Un precio por día: el historial de precios no se edita.
    if (userError.code === 'ALREADY_EXISTS')
      return {
        error: 'Ya cambiaste el precio de este plan hoy. Si te equivocaste, el cambio nuevo se puede hacer mañana.',
      };
    return { error: userError.message };
  }

  revalidatePath(`/panel/${parsed.data.slug}/planes`);
  return { ok: true };
}
