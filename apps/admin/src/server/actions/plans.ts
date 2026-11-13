'use server';

import { revalidatePath } from 'next/cache';
import { toAmountString, toPositiveInteger } from '@gymbros/core';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { publishLanding, readLanding } from '@/server/landing';

export type PlanState = { error?: string; ok?: string };

const OVERRIDES = {
  NOT_FOUND: 'No encontramos ese plan.',
  FORBIDDEN: 'Solo un superadmin puede tocar los planes.',
};

export async function savePlanAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ code: z.string().min(1), reason: z.string().trim().min(5, 'El motivo necesita 5 caracteres.') })
    .safeParse({ code: formData.get('code'), reason: formData.get('reason') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  // "50.000" son cincuenta mil y "1.000" socios son mil: antes Number() los leía como 50 y 1,
  // y "1,000" daba NaN, que viaja como null (sin límite).
  let price: string;
  let limits: (number | null)[];
  try {
    price = toAmountString(String(formData.get('price') ?? ''));
  } catch {
    return { error: 'Precio inválido. Escribilo como 50.000 o 50000,50.' };
  }
  try {
    limits = ['maxMembers', 'maxStaff', 'maxBranches', 'maxExports'].map((key) =>
      toPositiveInteger(String(formData.get(key) ?? '')),
    );
  } catch {
    return { error: 'Los límites son números enteros (por ejemplo 100 o 1.000). Vacío es sin límite.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_update_saas_plan', {
    p_code: parsed.data.code,
    p_max_active_members: limits[0] as unknown as number,
    p_max_staff: limits[1] as unknown as number,
    p_max_branches: limits[2] as unknown as number,
    p_max_csv_exports_per_day: limits[3] as unknown as number,
    p_monthly_price: price as unknown as number,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: toUserError(error, 'No pudimos guardar el plan.', OVERRIDES) };

  revalidatePath('/planes');
  // La landing muestra los precios: se vuelve a publicar con los nuevos.
  try {
    await publishLanding(supabase, await readLanding(supabase));
  } catch {
    return { ok: 'Plan guardado, pero la landing no se actualizó. Publicala desde «Landing».' };
  }
  return { ok: 'Plan guardado. La landing muestra el precio nuevo en menos de un minuto.' };
}

export async function saveFeaturesAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ code: z.string().min(1), reason: z.string().trim().min(5, 'El motivo necesita 5 caracteres.') })
    .safeParse({ code: formData.get('code'), reason: formData.get('reason') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const enabled = new Set(formData.getAll('feature').map(String));
  const supabase = await createClient();
  // El catálogo sale de la base: un código del form que no esté ahí se ignora.
  const { data: catalog, error: catalogError } = await supabase.from('saas_features').select('code');
  if (catalogError) return { error: 'No pudimos leer las funciones. Probá de nuevo.' };

  // atajo: una llamada por función y sin transacción; si falla a mitad, volver a guardar lo corrige.
  for (const { code: feature } of catalog ?? []) {
    const { error } = await supabase.rpc('admin_set_plan_feature', {
      p_plan_code: parsed.data.code,
      p_feature: feature,
      p_enabled: enabled.has(feature),
      p_reason: parsed.data.reason,
    });
    if (error) return { error: toUserError(error, 'No pudimos guardar las funciones.', OVERRIDES) };
  }

  revalidatePath('/planes');
  // La landing muestra lo que incluye cada plan: se vuelve a publicar.
  try {
    await publishLanding(supabase, await readLanding(supabase));
  } catch {
    return { ok: 'Funciones guardadas, pero la landing no se actualizó. Publicala desde «Landing».' };
  }
  return { ok: 'Funciones guardadas.' };
}

/** Pone o saca una función del beta. Lo que está en beta no entra en lo incluido de la landing: se republica. */
export async function saveBetaAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({
      feature: z.string().regex(/^[a-z_]+$/),
      beta: z.boolean(),
      reason: z.string().trim().min(5, 'El motivo necesita 5 caracteres.'),
    })
    .safeParse({ feature: formData.get('feature'), beta: formData.get('beta') === 'true', reason: formData.get('reason') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_set_feature_beta', {
    p_feature: parsed.data.feature,
    p_beta: parsed.data.beta,
    p_reason: parsed.data.reason,
  });
  if (error)
    return { error: toUserError(error, 'No pudimos guardar el cambio.', { ...OVERRIDES, NOT_FOUND: 'No encontramos esa función.' }) };

  revalidatePath('/planes');
  const done = parsed.data.beta ? 'La función quedó en beta.' : 'La función salió del beta.';
  try {
    await publishLanding(supabase, await readLanding(supabase));
  } catch {
    return { ok: `${done} La landing no se actualizó: publicala desde «Landing».` };
  }
  return { ok: done };
}
