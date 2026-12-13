'use server';

import { revalidatePath } from 'next/cache';
import { formatDate, gymToday, toAmountString } from '@gymbros/core';
import { encryptField } from '@gymbros/crypto';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { paymentResult } from '@/lib/payment-result';
import { createClient } from '@/lib/supabase/server';

type IssueValues = { periodStart: string; periodEnd: string; dueDate: string; amount?: string };

/**
 * overlap: hay otra factura vigente en esas fechas y falta confirmar. values: lo tipeado, para que el formulario
 * no se vacíe al pedir la confirmación (React 19 lo resetea tras cada envío).
 */
export type BillingState = { error?: string; ok?: string; overlap?: boolean; values?: IssueValues };

const NOT_FOUND = { NOT_FOUND: 'No encontramos esa factura o gimnasio.' };

const AMOUNT_HELP = 'Monto inválido. Escribilo como 50.000 o 50000,50.';

export async function issueInvoiceAction(_prev: BillingState, formData: FormData): Promise<BillingState> {
  const parsed = z
    .object({
      gymId: z.uuid('Elegí un gimnasio.'),
      periodStart: z.string().min(1, 'Poné el inicio del período.'),
      periodEnd: z.string().min(1, 'Poné el fin del período.'),
      dueDate: z.string().min(1, 'Poné el vencimiento.'),
      amount: z.string().optional(),
      // Las fechas que se avisaron como pisadas: confirmar unas no sirve para otras.
      confirmOverlap: z.string().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const { gymId, confirmOverlap, ...values } = parsed.data;

  // Vacío = precio del plan. El monto viaja como string y lo valida Postgres (AGENTS.md §3).
  let amount: string | null = null;
  if (parsed.data.amount?.trim()) {
    try {
      amount = toAmountString(parsed.data.amount);
    } catch {
      return { error: AMOUNT_HELP, values };
    }
  }

  const supabase = await createClient();
  const failed = (error: { code?: string; message?: string }) => ({
    error: toUserError(error, 'No pudimos emitir la factura.', {
      ...NOT_FOUND,
      ALREADY_EXISTS: 'Ya hay una factura para ese período.',
    }),
    values,
  });

  // Dos facturas que se pisan se permiten, con confirmación (decisión del 13/12/2026). Se pregunta acá y no solo en
  // la pantalla: un envío sin la casilla nunca emite si hay otra factura vigente en esas fechas.
  if (confirmOverlap !== `${values.periodStart}_${values.periodEnd}`) {
    const { data, error } = await supabase.rpc('admin_saas_invoice_overlaps', {
      p_gym_id: gymId,
      p_period_start: values.periodStart,
      p_period_end: values.periodEnd,
    });
    if (error) return failed(error);
    const overlaps = (data as { period_start: string; period_end: string }[] | null) ?? [];
    // Mismo inicio que una vigente: la RPC no la emite nunca (ALREADY_EXISTS), así que no se pide confirmar.
    if (overlaps.some((i) => i.period_start === values.periodStart))
      return failed({ code: 'P0001', message: 'ALREADY_EXISTS' });
    if (overlaps.length > 0) {
      const dates = overlaps.map((i) => `${formatDate(i.period_start)} – ${formatDate(i.period_end)}`).join(', ');
      return {
        error: `Ya hay una factura de este gimnasio en esas fechas (${dates}). ¿Emitirla igual?`,
        overlap: true,
        values,
      };
    }
  }

  const { error } = await supabase.rpc('admin_issue_saas_invoice', {
    p_gym_id: gymId,
    p_period_start: values.periodStart,
    p_period_end: values.periodEnd,
    p_due_date: values.dueDate,
    p_amount: amount as unknown as number,
  });
  if (error) return failed(error);

  revalidatePath('/facturacion');
  revalidatePath(`/gimnasios/${gymId}`);
  return { ok: 'Factura emitida.' };
}

export async function invoiceAction(_prev: BillingState, formData: FormData): Promise<BillingState> {
  const parsed = z
    .object({
      tipo: z.enum(['pago', 'anular', 'cae']),
      invoiceId: z.uuid(),
      monto: z.string().optional(),
      medio: z.string().optional(),
      fecha: z.iso.date().or(z.literal('')).optional(),
      referencia: z.string().optional(),
      motivo: z.string().optional(),
      cae: z.string().optional(),
      clave: z.uuid().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const { tipo, invoiceId } = parsed.data;

  const supabase = await createClient();
  let error: { code?: string; message?: string } | null;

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
      // Mediodía de Argentina y nunca después de ahora (como el cobro de la app): la fecha sola es 00:00 UTC = 21:00 del día anterior.
      p_paid_at: new Date(
        Math.min(Date.parse(`${parsed.data.fecha || gymToday()}T12:00:00-03:00`), Date.now()),
      ).toISOString(),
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
    // La base recibe el cifrado y no puede medir el texto: el largo se valida acá.
    const motivo = parsed.data.motivo?.trim() ?? '';
    if (motivo.length < 5) return { error: 'El motivo necesita al menos 5 caracteres.' };
    if (motivo.length > 300) return { error: 'El motivo tiene hasta 300 caracteres.' };
    ({ error } = await supabase.rpc('admin_void_saas_invoice', {
      p_invoice_id: invoiceId,
      // Viaja y se guarda cifrado (D13).
      p_reason: encryptField(motivo, 'staff_text'),
    }));
  } else {
    ({ error } = await supabase.rpc('admin_set_arca_cae', {
      p_invoice_id: invoiceId,
      p_cae: parsed.data.cae ?? '',
    }));
  }

  if (error) return { error: toUserError(error, 'No pudimos guardar el cambio.', NOT_FOUND) };

  revalidatePath('/facturacion');
  return { ok: 'Listo.' };
}
