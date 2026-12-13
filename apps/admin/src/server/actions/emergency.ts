'use server';

import { revalidatePath } from 'next/cache';
import { encryptField } from '@gymbros/crypto';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { revealPhone } from '@/server/privileged/break-glass';
import { reauthenticate, totpCode } from '@/server/reauth';

export type GrantState = { error?: string; ok?: string; phone?: string };

async function userIdByEmail(supabase: Awaited<ReturnType<typeof createClient>>, email: string) {
  const { data } = await supabase.rpc('admin_search_user', { p_email: email });
  return (data as unknown as { user_id: string } | null)?.user_id ?? null;
}

export async function openGrantAction(_prev: GrantState, formData: FormData): Promise<GrantState> {
  const parsed = z
    .object({
      gymId: z.uuid().optional(),
      email: z.string().optional(),
      minutes: z.coerce.number().int().min(1).max(60),
      reason: z.string().trim().min(10, 'El motivo necesita al menos 10 caracteres.').max(500),
      codigo: totpCode,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  if (!parsed.data.gymId && !parsed.data.email) return { error: 'Elegí un gimnasio o un email.' };

  const supabase = await createClient();
  // Abre teléfonos de socios: pide un código nuevo aunque la sesión ya sea aal2.
  const codeError = await reauthenticate(supabase, parsed.data.codigo);
  if (codeError) return { error: codeError };

  let targetUserId: string | null = null;
  if (parsed.data.email) {
    targetUserId = await userIdByEmail(supabase, parsed.data.email);
    if (!targetUserId) return { error: 'No encontramos ese email.' };
  }

  const { error } = await supabase.rpc('admin_open_access_grant', {
    p_gym_id: (parsed.data.gymId || null) as unknown as string,
    p_target_user_id: targetUserId as unknown as string,
    // Solo "contact": nada lee un acceso "gym_detail" y abrirlo igual les avisaba a los dueños.
    p_data_scope: 'contact',
    // Viaja y se guarda cifrado (D13); el aviso a los dueños lleva el mismo cifrado.
    p_reason: encryptField(parsed.data.reason, 'staff_text'),
    p_minutes: parsed.data.minutes,
  });
  if (error)
    return {
      error: error.message === 'FORBIDDEN' ? 'Solo un superadmin abre accesos.' : 'No pudimos abrir el acceso.',
    };

  revalidatePath('/emergencia');
  return { ok: 'Acceso abierto.' };
}

export async function closeGrantAction(_prev: GrantState, formData: FormData): Promise<GrantState> {
  const parsed = z.object({ grantId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Acceso inválido.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_close_access_grant', { p_grant_id: parsed.data.grantId });
  if (error) return { error: 'No pudimos cerrar el acceso.' };

  revalidatePath('/emergencia');
  return { ok: 'Acceso cerrado.' };
}

export async function revealPhoneAction(_prev: GrantState, formData: FormData): Promise<GrantState> {
  const parsed = z.object({ grantId: z.uuid(), email: z.string().min(3) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: 'Elegí un acceso y escribí el email.' };

  const supabase = await createClient();
  const userId = await userIdByEmail(supabase, parsed.data.email);
  if (!userId) return { error: 'No encontramos ese email.' };

  const { data, error } = await supabase.rpc('admin_reveal_user_phone', {
    p_grant_id: parsed.data.grantId,
    p_user_id: userId,
  });
  if (error)
    return {
      error: toUserError(error, 'No pudimos buscar el teléfono.', {
        FORBIDDEN: 'Sin un acceso vigente de alcance "contacto" no se puede ver el teléfono.',
        NOT_FOUND: 'Ese usuario no tiene teléfono cargado.',
      }),
    };

  try {
    return { phone: revealPhone(data as string) };
  } catch {
    return { error: 'No pudimos descifrar el teléfono (revisá FIELD_ENC_KEYS).' };
  }
}
