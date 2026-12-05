'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { reauthenticate, totpCode } from '@/server/reauth';

export type StaffState = { error?: string; ok?: boolean };

// admin_set_platform_staff falla con INVALID_INPUT y el motivo en el detalle.
const DETAILS: Record<string, string> = {
  self: 'No podés quitarte tu propio acceso de superadmin.',
  last_superadmin: 'Tiene que quedar al menos un superadmin activo.',
  // La RPC no distingue un UUID inexistente de una cuenta sin factor: el texto cubre los dos casos.
  no_mfa:
    'No encontramos una cuenta con ese UUID y el segundo factor activado. Revisá el UUID; si está bien, pedile que active el segundo factor en la app GymBrOS (Seguridad) y probá de nuevo.',
};
const NO_ACCOUNT = 'No encontramos esa cuenta. Revisá el UUID.';

export async function setPlatformStaffAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = z
    .object({
      userId: z.uuid('Pegá el UUID del usuario.'),
      role: z.enum(['superadmin', 'support', 'finance', 'readonly'], 'Elegí un rol.'),
      active: z.boolean(),
      codigo: totpCode,
    })
    .safeParse({
      userId: String(formData.get('userId') ?? ''),
      role: String(formData.get('role') ?? ''),
      active: formData.get('active') === 'on',
      codigo: String(formData.get('codigo') ?? ''),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá el usuario y el rol.' };

  const supabase = await createClient();
  // Dar o quitar superadmin es lo más grave de la Admin: pide un código nuevo, como los cambios a un gimnasio.
  const codeError = await reauthenticate(supabase, parsed.data.codigo);
  if (codeError) return { error: codeError };
  const { error } = await supabase.rpc('admin_set_platform_staff', {
    p_user_id: parsed.data.userId,
    p_role: parsed.data.role,
    p_active: parsed.data.active,
  });
  if (error) {
    const detail = error.code === 'P0001' && error.message === 'INVALID_INPUT' ? error.details : '';
    // 23503: al desactivar, un UUID que no es de ninguna cuenta choca con la referencia a auth.users.
    if (error.code === '23503') return { error: NO_ACCOUNT };
    return {
      error: Object.hasOwn(DETAILS, detail)
        ? DETAILS[detail]
        : toUserError(error, 'No pudimos guardar el cambio.', { FORBIDDEN: 'Solo un superadmin cambia el equipo.' }),
    };
  }

  revalidatePath('/equipo');
  return { ok: true };
}
