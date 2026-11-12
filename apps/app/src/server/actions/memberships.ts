'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type ActionState = { error?: string; ok?: boolean };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';
const revalidate = (slug: string, memberId: string) => revalidatePath(`/panel/${slug}/socios/${memberId}`);

export async function assignPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), memberId: z.uuid(), planId: z.uuid(), startDate: z.string().min(1) })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      planId: field(formData, 'planId'),
      startDate: field(formData, 'startDate'),
    });
  if (!parsed.success) return { error: 'Elegí un plan y una fecha.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_membership', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
    p_plan_id: parsed.data.planId,
    p_start_date: parsed.data.startDate,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}

export async function pauseMembershipAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      membershipId: z.uuid(),
      from: z.string().min(1),
      until: z.string().min(1),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      membershipId: field(formData, 'membershipId'),
      from: field(formData, 'from'),
      until: field(formData, 'until'),
    });
  if (!parsed.success) return { error: 'Completá desde y hasta.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('pause_membership', {
    p_gym_id: parsed.data.gymId,
    p_membership_id: parsed.data.membershipId,
    p_from: parsed.data.from,
    p_until: parsed.data.until,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}

export async function clearPauseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z.object({ gymId: z.uuid(), slug: z.string(), memberId: z.uuid(), membershipId: z.uuid() }).safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    memberId: field(formData, 'memberId'),
    membershipId: field(formData, 'membershipId'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar la membresía.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('clear_membership_pause', {
    p_gym_id: parsed.data.gymId,
    p_membership_id: parsed.data.membershipId,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}

export async function cancelMembershipAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      membershipId: z.uuid(),
      effectiveDate: z.string().min(1),
      reason: z.string().trim().min(3, 'Escribí el motivo.').max(300),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      membershipId: field(formData, 'membershipId'),
      effectiveDate: field(formData, 'effectiveDate'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_membership', {
    p_gym_id: parsed.data.gymId,
    p_membership_id: parsed.data.membershipId,
    p_effective_date: parsed.data.effectiveDate,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}

export async function adjustInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      invoiceId: z.uuid(),
      kind: z.enum(['discount', 'correction']),
      amount: z.string().trim(),
      reason: z.string().trim().min(3, 'Escribí el motivo.').max(300),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      invoiceId: field(formData, 'invoiceId'),
      kind: field(formData, 'kind'),
      amount: field(formData, 'amount'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  let amount: string;
  try {
    // El descuento viaja con signo negativo; sin cuentas de plata en JS (AGENTS §3).
    amount = (parsed.data.kind === 'discount' ? '-' : '') + toAmountString(parsed.data.amount);
  } catch {
    return { error: 'Revisá el monto.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('add_invoice_adjustment', {
    p_gym_id: parsed.data.gymId,
    p_invoice_id: parsed.data.invoiceId,
    p_kind: parsed.data.kind,
    p_amount: amount as unknown as number,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}

export async function voidInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      invoiceId: z.uuid(),
      reason: z.string().trim().min(3).max(300),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      invoiceId: field(formData, 'invoiceId'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: 'Escribí el motivo (3 caracteres o más).' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('void_invoice', {
    p_gym_id: parsed.data.gymId,
    p_invoice_id: parsed.data.invoiceId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: toUserError(error).message };

  revalidate(parsed.data.slug, parsed.data.memberId);
  return { ok: true };
}
