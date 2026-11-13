'use server';

import { revalidatePath } from 'next/cache';
import { toAmountString } from '@gymbros/core';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type GymActionState = { error?: string; ok?: string };


/**
 * Reautenticación: además de la sesión aal2, se pide un código TOTP nuevo.
 * La RPC no puede saber si el código se reingresó, así que se valida acá antes.
 */
async function reauthenticate(supabase: Awaited<ReturnType<typeof createClient>>, code: string) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.find((item) => item.status === 'verified');
  if (error || !factor) return 'Tu cuenta no tiene un segundo factor verificado.';
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  return verifyError ? 'El código no es válido o venció. Probá de nuevo.' : null;
}

export async function gymAction(_prev: GymActionState, formData: FormData): Promise<GymActionState> {
  const parsed = z
    .object({
      tipo: z.enum(['plan', 'prueba', 'precio', 'estado', 'beta']),
      gymId: z.uuid(),
      motivo: z.string().trim().min(5, 'El motivo necesita al menos 5 caracteres.').max(500),
      codigo: z.string().regex(/^\d{6}$/, 'El código son 6 números.'),
      plan: z.string().optional(),
      fecha: z.string().optional(),
      precio: z.string().optional(),
      estado: z.enum(['active', 'suspended', 'closed']).optional(),
      beta: z.enum(['on']).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const { tipo, gymId, motivo, codigo, plan, fecha, precio, estado, beta } = parsed.data;

  const supabase = await createClient();
  const codeError = await reauthenticate(supabase, codigo);
  if (codeError) return { error: codeError };

  let message = 'Listo.';
  let error: { code?: string; message?: string } | null = null;

  if (tipo === 'plan') {
    if (!plan) return { error: 'Elegí un plan.' };
    const { data, error: rpcError } = await supabase.rpc('admin_change_gym_plan', {
      p_gym_id: gymId,
      p_plan_code: plan,
      p_reason: motivo,
    });
    error = rpcError;
    const result = data as { over_limit?: boolean } | null;
    if (result?.over_limit) message = 'Plan cambiado. Ojo: el gimnasio tiene más socios activos que el límite nuevo.';
  } else if (tipo === 'prueba') {
    if (!fecha) return { error: 'Elegí hasta cuándo se extiende la prueba.' };
    ({ error } = await supabase.rpc('admin_extend_trial', { p_gym_id: gymId, p_until: fecha, p_reason: motivo }));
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
      p_reason: motivo,
    }));
    if (!error) message = price === null ? 'Se quitó el precio especial.' : 'Precio especial guardado.';
  } else if (tipo === 'beta') {
    ({ error } = await supabase.rpc('admin_set_early_access', {
      p_gym_id: gymId,
      p_enabled: beta === 'on',
      p_reason: motivo,
    }));
    if (!error) message = beta === 'on' ? 'El gimnasio está en el grupo beta.' : 'El gimnasio salió del grupo beta.';
  } else {
    if (!estado) return { error: 'Elegí el estado.' };
    ({ error } = await supabase.rpc('admin_set_gym_status', {
      p_gym_id: gymId,
      p_status: estado,
      p_reason: motivo,
    }));
  }

  if (error)
    return { error: toUserError(error, 'No pudimos guardar el cambio.', { NOT_FOUND: 'No encontramos ese gimnasio o plan.' }) };

  revalidatePath(`/gimnasios/${gymId}`);
  revalidatePath('/gimnasios');
  return { ok: message };
}
