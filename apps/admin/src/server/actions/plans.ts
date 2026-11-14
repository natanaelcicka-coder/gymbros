'use server';

import { revalidatePath } from 'next/cache';
import { formatMoney, toAmountString, toPositiveInteger } from '@gymbros/core';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { publishLanding, readLanding } from '@/server/landing';

const typed = z.string().trim().max(20);
const planSchema = z.object({
  code: z.string().min(1),
  price: typed,
  maxMembers: typed,
  maxStaff: typed,
  maxBranches: typed,
  maxExports: typed,
});

export type PlanState = {
  error?: string;
  ok?: string;
  // Lo enviado vuelve con el error: React 19 resetea el formulario y sin esto se pierde lo tipeado.
  values?: Omit<z.infer<typeof planSchema>, 'code'>;
  features?: string[];
};

const OVERRIDES = {
  NOT_FOUND: 'No encontramos ese plan.',
  FORBIDDEN: 'Solo un superadmin puede tocar los planes.',
};

// atajo: la RPC exige motivo de 5 a 500; si se quita de la firma: migración nueva + pgTAP + tipos
const REASON = 'Cambio desde Planes (sin motivo)';

export async function savePlanAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const { code, ...values } = parsed.data;

  // "50.000" son cincuenta mil y "1.000" socios son mil: antes Number() los leía como 50 y 1,
  // y "1,000" daba NaN, que viaja como null (sin límite).
  let price: string;
  let limits: (number | null)[];
  try {
    price = toAmountString(values.price);
  } catch {
    return { error: 'Precio inválido. Escribilo como 50.000 o 50000,50.', values };
  }
  try {
    limits = [values.maxMembers, values.maxStaff, values.maxBranches, values.maxExports].map((value) =>
      toPositiveInteger(value),
    );
  } catch {
    return { error: 'Los límites son números enteros (por ejemplo 100 o 1.000). Vacío es sin límite.', values };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_update_saas_plan', {
    p_code: code,
    p_max_active_members: limits[0] as unknown as number,
    p_max_staff: limits[1] as unknown as number,
    p_max_branches: limits[2] as unknown as number,
    p_max_csv_exports_per_day: limits[3] as unknown as number,
    p_monthly_price: price as unknown as number,
    p_reason: REASON,
  });
  if (error) return { error: toUserError(error, 'No pudimos guardar el plan.', OVERRIDES), values };

  revalidatePath('/planes');
  // El monto vuelve formateado: un "60.00" guardado como 60 pesos se ve en el acto.
  const saved = `Plan guardado: ${formatMoney(price)} por mes`;
  // La landing muestra los precios: se vuelve a publicar con los nuevos.
  try {
    await publishLanding(supabase, await readLanding(supabase));
  } catch {
    return { ok: `${saved}, pero la landing no se actualizó. Publicala desde «Landing».` };
  }
  return { ok: `${saved}. La landing lo muestra en hasta un minuto.` };
}

export async function saveFeaturesAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ code: z.string().min(1), features: z.array(z.string().max(64)).max(200) })
    .safeParse({ code: formData.get('code'), features: formData.getAll('feature') });
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const { code, features } = parsed.data;

  const enabled = new Set(features);
  const supabase = await createClient();
  // El catálogo sale de la base: un código del form que no esté ahí se ignora.
  const { data: catalog, error: catalogError } = await supabase.from('saas_features').select('code');
  if (catalogError) return { error: 'No pudimos leer las funciones. Probá de nuevo.', features };

  // atajo: una llamada por función y sin transacción; si falla a mitad, volver a guardar lo corrige.
  for (const { code: feature } of catalog ?? []) {
    const { error } = await supabase.rpc('admin_set_plan_feature', {
      p_plan_code: code,
      p_feature: feature,
      p_enabled: enabled.has(feature),
      p_reason: REASON,
    });
    if (error) return { error: toUserError(error, 'No pudimos guardar las funciones.', OVERRIDES), features };
  }

  revalidatePath('/planes');
  // La landing muestra lo que incluye cada plan: se vuelve a publicar.
  try {
    await publishLanding(supabase, await readLanding(supabase));
  } catch {
    return { ok: 'Funciones guardadas, pero la landing no se actualizó. Publicala desde «Landing».' };
  }
  return { ok: 'Funciones guardadas. La landing lo muestra en hasta un minuto.' };
}

/** Pone o saca una función del beta. Lo que está en beta no entra en lo incluido de la landing: se republica. */
export async function saveBetaAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ feature: z.string().regex(/^[a-z_]+$/), beta: z.boolean() })
    .safeParse({ feature: formData.get('feature'), beta: formData.get('beta') === 'true' });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_set_feature_beta', {
    p_feature: parsed.data.feature,
    p_beta: parsed.data.beta,
    p_reason: REASON,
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
  return { ok: `${done} La landing lo muestra en hasta un minuto.` };
}
