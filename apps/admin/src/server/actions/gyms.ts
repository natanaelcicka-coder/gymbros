'use server';

import { revalidatePath } from 'next/cache';
import { formatDate, toAmountString } from '@gymbros/core';
import { encryptField } from '@gymbros/crypto';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { reauthenticate, totpCode } from '@/server/reauth';

export type GymActionState = { error?: string; ok?: string };

export async function gymAction(_prev: GymActionState, formData: FormData): Promise<GymActionState> {
  const parsed = z
    .object({
      tipo: z.enum(['plan', 'prueba', 'precio', 'estado', 'beta', 'cortesia']),
      gymId: z.uuid(),
      motivo: z.string().trim().max(500).optional(),
      codigo: totpCode,
      plan: z.string().optional(),
      fecha: z.string().optional(),
      precio: z.string().optional(),
      estado: z.enum(['active', 'suspended', 'closed']).optional(),
      beta: z.enum(['on']).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const { tipo, gymId, motivo = '', codigo, plan, fecha, precio, estado, beta } = parsed.data;
  // La cortesía es la única que no pide motivo (decisión del dueño, 14/11/2026).
  if (tipo !== 'cortesia' && motivo.length < 5) return { error: 'El motivo necesita al menos 5 caracteres.' };
  // El motivo viaja y se guarda cifrado (D13); la auditoría de la Admin lo descifra al mostrarlo.
  const reason = tipo === 'cortesia' ? '' : encryptField(motivo, 'staff_text');
  // Vacío quita la cortesía. Se revisa antes de gastar el código; el rango lo valida la base con el "hoy" del gimnasio.
  const until = fecha?.trim() || null;
  if (tipo === 'cortesia' && until && !z.iso.date().safeParse(until).success) return { error: 'Revisá la fecha.' };

  const supabase = await createClient();
  const codeError = await reauthenticate(supabase, codigo);
  if (codeError) return { error: codeError };

  let message = 'Listo.';
  let error: { code?: string; message?: string } | null;

  if (tipo === 'plan') {
    if (!plan) return { error: 'Elegí un plan.' };
    const { data, error: rpcError } = await supabase.rpc('admin_change_gym_plan', {
      p_gym_id: gymId,
      p_plan_code: plan,
      p_reason: reason,
    });
    error = rpcError;
    const result = data as { over_limit?: boolean; price_override_cleared?: boolean } | null;
    const notes = [
      result?.price_override_cleared && 'Se quitó el precio especial: ahora rige el precio de lista del plan nuevo.',
      result?.over_limit && 'Ojo: el gimnasio tiene más socios activos que el límite nuevo.',
    ].filter(Boolean);
    if (notes.length) message = ['Plan cambiado.', ...notes].join(' ');
  } else if (tipo === 'prueba') {
    if (!fecha) return { error: 'Elegí hasta cuándo se extiende la prueba.' };
    ({ error } = await supabase.rpc('admin_extend_trial', { p_gym_id: gymId, p_until: fecha, p_reason: reason }));
  } else if (tipo === 'precio') {
    // Vacío quita el precio especial. "50.000" son cincuenta mil: toAmountString lo lee como en Argentina.
    let price: string | null = null;
    if (precio?.trim()) {
      try {
        price = toAmountString(precio);
      } catch {
        return { error: 'Precio inválido. Escribilo como 50.000 o 50000,50.' };
      }
    }
    ({ error } = await supabase.rpc('admin_set_price_override', {
      p_gym_id: gymId,
      p_price: price as unknown as number,
      p_reason: reason,
    }));
    if (!error) message = price === null ? 'Se quitó el precio especial.' : 'Precio especial guardado.';
  } else if (tipo === 'beta') {
    ({ error } = await supabase.rpc('admin_set_early_access', {
      p_gym_id: gymId,
      p_enabled: beta === 'on',
      p_reason: reason,
    }));
    if (!error) message = beta === 'on' ? 'El gimnasio está en el grupo beta.' : 'El gimnasio salió del grupo beta.';
  } else if (tipo === 'cortesia') {
    const { data, error: rpcError } = await supabase.rpc('admin_set_gym_courtesy', {
      p_gym_id: gymId,
      p_until: until as unknown as string,
    });
    error = rpcError;
    const result = data as { plan_name?: string; open_invoices?: number } | null;
    const open = result?.open_invoices ?? 0;
    if (!error)
      message = until
        ? `Cortesía guardada: tiene el plan ${result?.plan_name ?? 'más completo'} hasta el ${formatDate(until)}. No se le cobra mientras dure.${
            open > 0 ? ` Ojo: ya tiene ${open} factura(s) emitida(s) que tocan esas fechas; no se anulan solas.` : ''
          }`
        : 'Se quitó la cortesía. Ya está de nuevo en su plan.';
  } else {
    if (!estado) return { error: 'Elegí el estado.' };
    ({ error } = await supabase.rpc('admin_set_gym_status', {
      p_gym_id: gymId,
      p_status: estado,
      p_reason: reason,
    }));
  }

  if (error)
    return {
      error: toUserError(error, 'No pudimos guardar el cambio.', {
        NOT_FOUND: 'No encontramos ese gimnasio o plan.',
        ...(tipo === 'cortesia' && {
          INVALID_INPUT: 'Elegí una fecha entre hoy y dentro de un año.',
          GYM_NOT_WRITABLE: 'Ese gimnasio está suspendido o cerrado.',
        }),
      }),
    };

  revalidatePath(`/gimnasios/${gymId}`);
  revalidatePath('/gimnasios');
  return { ok: message };
}
