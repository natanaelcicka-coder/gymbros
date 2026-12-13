'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  branchSchema,
  createGymSchema,
  gymSettingsSchema,
  toAmountString,
  updateBranchSchema,
  updateGymSchema,
} from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { ERROR_MESSAGES, toUserError } from '@/lib/errors';

/** `values`: lo que escribió en el alta, para volver a mostrarlo (React vacía el formulario al terminar). */
export type GymFormState = { error?: string; ok?: boolean; values?: Record<string, string> };

// Lo que responde check_promo_code cuando el código no sirve, con el mismo texto que el canje.
const PROMO_REASON: Record<string, string> = {
  not_found: ERROR_MESSAGES.PROMO_INVALID!,
  expired: ERROR_MESSAGES.PROMO_EXPIRED!,
  exhausted: ERROR_MESSAGES.PROMO_EXHAUSTED!,
};

export async function createGymAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = createGymSchema.safeParse({
    name: field(formData, 'name'),
    slug: field(formData, 'slug'),
    branchName: field(formData, 'branchName'),
    promoCode: field(formData, 'promoCode').trim() || undefined,
  });
  const values = {
    name: field(formData, 'name'),
    branchName: field(formData, 'branchName'),
    promoCode: field(formData, 'promoCode'),
  };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.', values };
  const { promoCode, slug } = parsed.data;

  const supabase = await createClient();
  // Un código que no sirve frena el alta: si no, el gimnasio quedaría creado sin lo que vino a buscar.
  if (promoCode) {
    const { data, error } = await supabase.rpc('check_promo_code', { p_code: promoCode });
    if (error) return { error: toUserError(error).message, values };
    const check = data as { valid?: boolean; reason?: string | null } | null;
    if (!check?.valid) return { error: PROMO_REASON[check?.reason ?? ''] ?? ERROR_MESSAGES.PROMO_INVALID, values };
  }

  const { data: gymId, error } = await supabase.rpc('create_gym', {
    p_name: parsed.data.name,
    p_slug: slug,
    p_branch_name: parsed.data.branchName,
  });
  // SLUG_TAKEN y FREE_PLAN_ALREADY_USED ya tienen su mensaje en lib/errors.
  if (error) return { error: toUserError(error).message, values };

  if (promoCode) {
    // El gimnasio ya existe: si el canje falla, se reintenta desde Plan GymBrOS en vez de perder el alta.
    // Va el código (pudo venir en el link y no saberlo) y el motivo, para que no reintente a ciegas.
    const { data, error: redeemError } = await supabase.rpc('redeem_promo_code', {
      p_gym_id: gymId,
      p_code: promoCode,
    });
    const reason = redeemError ? toUserError(redeemError).code : (data as { error?: string } | null)?.error;
    if (reason) {
      const query = new URLSearchParams({ promo: 'error', codigo: promoCode, motivo: reason });
      redirect(`/panel/${slug}/plan-gymbros?${query}`);
    }
  }

  redirect(`/panel/${slug}`);
}

export async function updateGymAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = updateGymSchema.safeParse({
    gymId: field(formData, 'gymId'),
    name: field(formData, 'name'),
    paymentInstructions: field(formData, 'paymentInstructions'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_gym', {
    p_gym_id: parsed.data.gymId,
    p_name: parsed.data.name,
    p_payment_instructions: parsed.data.paymentInstructions ?? '',
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${field(formData, 'slug')}`, 'layout');
  return { ok: true };
}

export async function updateGymSettingsAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = gymSettingsSchema.safeParse({
    gymId: field(formData, 'gymId'),
    graceDays: field(formData, 'graceDays'),
    dueSoonDays: field(formData, 'dueSoonDays'),
    invoiceLeadDays: field(formData, 'invoiceLeadDays'),
    lateFeeType: field(formData, 'lateFeeType'),
    lateFeeValue: field(formData, 'lateFeeValue'),
    lateFeePercentBase: field(formData, 'lateFeePercentBase'),
    lateFeeAfterDays: field(formData, 'lateFeeAfterDays'),
    inactivityAlertDays: field(formData, 'inactivityAlertDays'),
  });
  if (!parsed.success) return { error: 'Revisá los números: hay valores fuera de rango.' };

  let lateFeeValue: string;
  try {
    lateFeeValue = toAmountString(parsed.data.lateFeeValue);
  } catch {
    return { error: 'Revisá el valor del recargo.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_gym_settings', {
    p_gym_id: parsed.data.gymId,
    p_grace_days: parsed.data.graceDays,
    p_due_soon_days: parsed.data.dueSoonDays,
    p_invoice_lead_days: parsed.data.invoiceLeadDays,
    p_late_fee_type: parsed.data.lateFeeType,
    p_late_fee_value: lateFeeValue as unknown as number,
    p_late_fee_after_days: parsed.data.lateFeeAfterDays,
    p_inactivity_alert_days: parsed.data.inactivityAlertDays,
    p_late_fee_percent_base: parsed.data.lateFeePercentBase,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${field(formData, 'slug')}/configuracion`);
  return { ok: true };
}

export async function createBranchAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = branchSchema.safeParse({
    gymId: field(formData, 'gymId'),
    name: field(formData, 'name'),
    address: field(formData, 'address'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_branch', {
    p_gym_id: parsed.data.gymId,
    p_name: parsed.data.name,
    p_address: parsed.data.address ?? '',
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${field(formData, 'slug')}/configuracion`);
  return { ok: true };
}

export async function updateBranchAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = updateBranchSchema.safeParse({
    branchId: field(formData, 'branchId'),
    name: field(formData, 'name'),
    address: field(formData, 'address'),
    active: formData.get('active') === 'true',
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_branch', {
    p_branch_id: parsed.data.branchId,
    p_name: parsed.data.name,
    p_address: parsed.data.address ?? '',
    p_active: parsed.data.active,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${field(formData, 'slug')}/configuracion`);
  return { ok: true };
}
