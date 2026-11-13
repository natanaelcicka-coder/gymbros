'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type PaymentState = { error?: string; ok?: boolean; paymentId?: string };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

const METHODS = ['cash', 'transfer', 'mercadopago_gym', 'card', 'other'] as const;

export async function registerPaymentAction(_prev: PaymentState, formData: FormData): Promise<PaymentState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      amount: z.string().trim(),
      method: z.enum(METHODS),
      // Con una fecha inválida, new Date(NaN).toISOString() tiraría un 500 en vez de un aviso.
      paidAt: z.iso.date('Elegí la fecha del cobro.'),
      idempotencyKey: z.uuid('Falta la clave de idempotencia.'),
      reference: z.string().max(120).optional(),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      amount: field(formData, 'amount'),
      method: field(formData, 'method'),
      paidAt: field(formData, 'paidAt'),
      idempotencyKey: field(formData, 'idempotencyKey'),
      reference: field(formData, 'reference'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  let amount: string;
  try {
    amount = toAmountString(parsed.data.amount);
  } catch {
    return { error: 'Revisá el monto.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('register_payment', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
    p_amount: amount as unknown as number,
    p_method: parsed.data.method,
    // Mediodía del día elegido, pero nunca en el futuro: la base rechaza pagos futuros (a las 9 todavía no son las 12).
    p_paid_at: new Date(Math.min(Date.parse(`${parsed.data.paidAt}T12:00:00-03:00`), Date.now())).toISOString(),
    p_idempotency_key: parsed.data.idempotencyKey,
    p_reference: parsed.data.reference || (null as unknown as string),
    p_notes: null as unknown as string,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true, paymentId: data as unknown as string };
}

export async function voidPaymentAction(_prev: PaymentState, formData: FormData): Promise<PaymentState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      memberId: z.uuid(),
      paymentId: z.uuid(),
      reason: z.string().trim().min(5).max(300),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      paymentId: field(formData, 'paymentId'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: 'Escribí el motivo (5 caracteres o más).' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('void_payment', {
    p_gym_id: parsed.data.gymId,
    p_payment_id: parsed.data.paymentId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true };
}
