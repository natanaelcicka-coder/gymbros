'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { encryptField } from '@gymbros/crypto';
import { gymToday, toAmountString } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';

export type PaymentState = {
  error?: string;
  ok?: boolean;
  paymentId?: string;
  receipt?: { amount: string; method: string; paid_at: string } | null;
};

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
  // Una fecha futura se guardaba como "ahora" sin avisar: el cobro quedaba en un día distinto del que se cargó.
  if (parsed.data.paidAt > gymToday()) {
    return { error: 'La fecha del cobro no puede ser futura. Elegí hoy o un día anterior.' };
  }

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
    // Mediodía de Argentina del día elegido, pero nunca en el futuro: hoy a las 9 todavía no son las 12 y la base rechaza pagos futuros.
    p_paid_at: new Date(Math.min(Date.parse(`${parsed.data.paidAt}T12:00:00-03:00`), Date.now())).toISOString(),
    p_idempotency_key: parsed.data.idempotencyKey,
    p_reference: parsed.data.reference || (null as unknown as string),
    p_notes: null as unknown as string,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  // Un reintento puede recuperar un pago anterior. Si falla esta lectura, el cobro igual quedó registrado.
  const { data: receipt } = await supabase
    .from('payments')
    .select('amount::text, method, paid_at')
    .eq('gym_id', parsed.data.gymId)
    .eq('gym_member_id', parsed.data.memberId)
    .eq('id', data)
    .single();
  return { ok: true, paymentId: data, receipt };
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
    // Texto libre del staff: viaja y se guarda cifrado (D13).
    p_reason: encryptField(parsed.data.reason, 'staff_text'),
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true };
}
