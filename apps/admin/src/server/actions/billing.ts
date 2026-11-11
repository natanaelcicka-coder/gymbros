'use server';

import { revalidatePath } from 'next/cache';
import { gymToday, toAmountString } from '@gymbros/core';
import { z } from 'zod';
import { paymentResult } from '@/lib/payment-result';
import { createClient } from '@/lib/supabase/server';

export type BillingState = { error?: string; ok?: string };

const HUMAN: Record<string, string> = {
  INVALID_INPUT: 'Revisá los datos.',
  NOT_FOUND: 'No encontramos esa factura o gimnasio.',
  ALREADY_EXISTS: 'Ya hay una factura para ese período.',
  ALREADY_VOIDED: 'Esa factura ya estaba anulada.',
  PAYMENT_EXCEEDS_BALANCE: 'El pago supera el saldo de la factura.',
  FORBIDDEN: 'Tu rol no puede hacer esta acción.',
  MFA_REQUIRED: 'Volvé a verificar el segundo factor.',
};

const AMOUNT_HELP = 'Monto inválido. Escribilo como 50.000 o 50000,50.';

export async function issueInvoiceAction(_prev: BillingState, formData: FormData): Promise<BillingState> {
  const parsed = z
    .object({
      gymId: z.uuid('Elegí un gimnasio.'),
      periodStart: z.string().min(1, 'Poné el inicio del período.'),
      periodEnd: z.string().min(1, 'Poné el fin del período.'),
      dueDate: z.string().min(1, 'Poné el vencimiento.'),
      amount: z.string().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  // Vacío = precio del plan. El monto viaja como string y lo valida Postgres (AGENTS.md §3).
  let amount: string | null = null;
  if (parsed.data.amount?.trim()) {
    try {
      amount = toAmountString(parsed.data.amount);
    } catch {
      return { error: AMOUNT_HELP };
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_issue_saas_invoice', {
    p_gym_id: parsed.data.gymId,
    p_period_start: parsed.data.periodStart,
    p_period_end: parsed.data.periodEnd,
    p_due_date: parsed.data.dueDate,
    p_amount: amount as unknown as number,
  });
  if (error) return { error: HUMAN[error.message ?? ''] ?? 'No pudimos emitir la factura.' };

  revalidatePath('/facturacion');
  return { ok: 'Factura emitida.' };
}

export async function invoiceAction(_prev: BillingState, formData: FormData): Promise<BillingState> {
  const parsed = z
    .object({
      tipo: z.enum(['pago', 'anular', 'cae']),
      invoiceId: z.uuid(),
      monto: z.string().optional(),
      medio: z.string().optional(),
      fecha: z.string().optional(),
      referencia: z.string().optional(),
      motivo: z.string().optional(),
      cae: z.string().optional(),
      clave: z.uuid().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const { tipo, invoiceId } = parsed.data;

  const supabase = await createClient();
  let error: { message?: string } | null = null;

  if (tipo === 'pago') {
    let amount: string;
    try {
      amount = toAmountString(parsed.data.monto ?? '');
    } catch {
      return { error: AMOUNT_HELP };
    }
    if (amount === '0.00') return { error: AMOUNT_HELP };
    if (!parsed.data.medio) return { error: 'Elegí el medio.' };
    if (!parsed.data.clave) return { error: 'Faltó la clave del formulario: recargá la página.' };
    const paid = await supabase.rpc('admin_register_saas_payment', {
      p_invoice_id: invoiceId,
      p_amount: amount as unknown as number,
      p_method: parsed.data.medio,
      p_paid_at: (parsed.data.fecha || gymToday()) as unknown as string,
      p_reference: (parsed.data.referencia || null) as unknown as string,
      p_idempotency_key: parsed.data.clave,
    });
    error = paid.error;
    if (!error) {
      const result = paymentResult(paid.data);
      if (result.ok) revalidatePath('/facturacion');
      return result;
    }
  } else if (tipo === 'anular') {
    ({ error } = await supabase.rpc('admin_void_saas_invoice', {
      p_invoice_id: invoiceId,
      p_reason: parsed.data.motivo ?? '',
    }));
  } else {
    ({ error } = await supabase.rpc('admin_set_arca_cae', {
      p_invoice_id: invoiceId,
      p_cae: parsed.data.cae ?? '',
    }));
  }

  if (error) return { error: HUMAN[error.message ?? ''] ?? 'No pudimos guardar el cambio.' };

  revalidatePath('/facturacion');
  return { ok: 'Listo.' };
}
