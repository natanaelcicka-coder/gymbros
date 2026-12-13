'use server';

import { revalidatePath } from 'next/cache';
import { gymToday } from '@gymbros/core';
import { encryptStaffText } from '@gymbros/crypto';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { PROMO_CODE_RE } from '@/lib/saas';
import { createClient } from '@/lib/supabase/server';

/** `values`: lo que se cargó, para volver a mostrarlo si hubo error (React vacía el formulario al terminar). */
export type PromoState = { error?: string; ok?: string; values?: Record<string, string> };

// El formulario solo manda los campos del tipo elegido; un campo vacío es "no aplica".
const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const int = (min: number, max: number, error: string) =>
  z.preprocess(blankToNull, z.coerce.number({ error }).int(error).min(min, error).max(max, error).nullable());

const createSchema = z
  .object({
    code: z
      .string({ error: 'Poné el código.' })
      .trim()
      .toUpperCase()
      .regex(PROMO_CODE_RE, 'El código va de 4 a 32 letras, números o guiones, sin guion al principio ni al final.'),
    kind: z.enum(['free_days', 'percent_off'], { error: 'Elegí qué da el código.' }),
    planCode: z.preprocess(blankToNull, z.string().nullable()),
    freeDays: int(1, 365, 'Los días gratis van de 1 a 365.'),
    percentOff: int(1, 100, 'El descuento va de 1 a 100 %.'),
    discountMonths: int(1, 24, 'Los meses de descuento van de 1 a 24.'),
    expiresOn: z.preprocess(blankToNull, z.iso.date({ error: 'La fecha de vencimiento no es válida.' }).nullable()),
    maxRedemptions: int(1, 100000, 'El cupo va de 1 a 100.000 usos.'),
    note: z.preprocess(blankToNull, z.string().trim().max(200, 'La nota tiene hasta 200 caracteres.').nullable()),
  })
  .superRefine((data, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (data.kind === 'free_days') {
      if (!data.planCode || data.planCode === 'free') fail('Elegí el plan que se prueba gratis.');
      if (data.freeDays === null) fail('Poné cuántos días gratis da.');
    } else {
      if (data.percentOff === null) fail('Poné el porcentaje de descuento.');
      if (data.discountMonths === null) fail('Poné por cuántos meses rige el descuento.');
    }
    // "AAAA-MM-DD" se compara como texto; la base lo vuelve a validar.
    if (data.expiresOn && data.expiresOn < gymToday()) fail('La fecha de vencimiento ya pasó.');
  });

export async function createPromoAction(_prev: PromoState, formData: FormData): Promise<PromoState> {
  const values = Object.fromEntries(
    [...formData].filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
  const parsed = createSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.', values };
  const d = parsed.data;
  const isFree = d.kind === 'free_days';

  const supabase = await createClient();
  // Los null viajan como null: la RPC ignora los campos del otro tipo.
  const { error } = await supabase.rpc('admin_create_promo_code', {
    p_code: d.code,
    p_kind: d.kind,
    p_plan_code: (isFree ? d.planCode : null) as unknown as string,
    p_free_days: (isFree ? d.freeDays : null) as unknown as number,
    p_percent_off: (isFree ? null : d.percentOff) as unknown as number,
    p_discount_months: (isFree ? null : d.discountMonths) as unknown as number,
    p_expires_on: d.expiresOn as unknown as string,
    p_max_redemptions: d.maxRedemptions as unknown as number,
    // Nota interna opcional: viaja y se guarda cifrada (D13).
    p_note: encryptStaffText(d.note) as unknown as string,
  });
  if (error)
    return {
      error: toUserError(error, 'No pudimos crear el código.', {
        ALREADY_EXISTS: 'Ya existe un código con ese nombre.',
        FORBIDDEN: 'Solo superadmin o finanzas pueden crear códigos.',
      }),
      values,
    };

  revalidatePath('/promociones');
  return { ok: `Código ${d.code} creado.` };
}

export async function setPromoActiveAction(_prev: PromoState, formData: FormData): Promise<PromoState> {
  const parsed = z.object({ id: z.uuid(), active: z.enum(['true', 'false']) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Revisá los datos.' };
  const active = parsed.data.active === 'true';

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_set_promo_code_active', { p_id: parsed.data.id, p_active: active });
  if (error)
    return {
      error: toUserError(error, 'No pudimos guardar el cambio.', {
        NOT_FOUND: 'No encontramos ese código.',
        FORBIDDEN: 'Solo superadmin o finanzas pueden pausar códigos.',
      }),
    };

  revalidatePath('/promociones');
  revalidatePath(`/promociones/${parsed.data.id}`);
  return { ok: active ? 'Código activado.' : 'Código pausado.' };
}
