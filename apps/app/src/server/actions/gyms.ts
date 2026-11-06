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
import { toUserError } from '@/lib/errors';

export type GymFormState = { error?: string; ok?: boolean };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

export async function createGymAction(_prev: GymFormState, formData: FormData): Promise<GymFormState> {
  const parsed = createGymSchema.safeParse({
    name: field(formData, 'name'),
    slug: field(formData, 'slug'),
    branchName: field(formData, 'branchName'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_gym', {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_branch_name: parsed.data.branchName,
  });
  // SLUG_TAKEN y FREE_PLAN_ALREADY_USED ya tienen su mensaje en lib/errors.
  if (error) return { error: toUserError(error).message };

  redirect(`/panel/${parsed.data.slug}`);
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
