'use server';

import { revalidatePath } from 'next/cache';
import { chooseSaasPlanSchema, formatDate, redeemPromoSchema } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { promoError, toUserError } from '@/lib/errors';

/** `code`: lo que escribió, para volver a mostrarlo (React vacía el formulario al terminar la acción). */
export type SaasPlanState = { error?: string; ok?: boolean; message?: string; code?: string };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

// 'layout': el banner del panel (prueba, exceso, solo lectura) cambia con el plan.
const refresh = (formData: FormData) => revalidatePath(`/panel/${field(formData, 'slug')}`, 'layout');

export async function chooseSaasPlanAction(_prev: SaasPlanState, formData: FormData): Promise<SaasPlanState> {
  const parsed = chooseSaasPlanSchema.safeParse({
    gymId: field(formData, 'gymId'),
    planCode: field(formData, 'planCode'),
  });
  if (!parsed.success) return { error: 'Elegí un plan.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('choose_saas_plan', {
    p_gym_id: parsed.data.gymId,
    p_plan_code: parsed.data.planCode,
  });
  if (error) return { error: toUserError(error).message };

  refresh(formData);
  return { ok: true };
}

type Redeemed = {
  /** Los PROMO_* vuelven acá y no como excepción, para que cuenten en el tope de intentos. */
  error?: string;
  kind: 'free_days' | 'percent_off';
  trial_ends_on: string | null;
  discount_percent: number | null;
  discount_until: string | null;
};

export async function redeemPromoAction(_prev: SaasPlanState, formData: FormData): Promise<SaasPlanState> {
  const parsed = redeemPromoSchema.safeParse({ gymId: field(formData, 'gymId'), code: field(formData, 'code') });
  const typed = field(formData, 'code');
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá el código.', code: typed };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('redeem_promo_code', {
    p_gym_id: parsed.data.gymId,
    p_code: parsed.data.code,
  });
  if (error) return { error: toUserError(error).message, code: typed };
  const result = data as unknown as Redeemed;
  if (result.error) return { error: promoError(result.error), code: typed };

  refresh(formData);
  const message =
    result.kind === 'free_days' && result.trial_ends_on
      ? `Listo: tenés la prueba gratis hasta el ${formatDate(result.trial_ends_on)}.`
      : result.kind === 'percent_off' && result.discount_until
        ? `Listo: tenés ${result.discount_percent} % de descuento en tus facturas hasta el ${formatDate(result.discount_until)}.`
        : 'Listo: aplicamos el código.';
  return { ok: true, message };
}
