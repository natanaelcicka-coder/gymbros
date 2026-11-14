'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { changePasswordSchema } from '@gymbros/core';
import { toAuthError } from '@/lib/errors';
import { requirePlatformStaff } from '@/server/guard';
import { reauthenticate, totpCode } from '@/server/reauth';

export type AccountState = { error?: string; ok?: boolean };

const PASSWORD_FAILED = 'No pudimos cambiar la contraseña. Probá de nuevo con un código nuevo.';
const SIGN_OUT_FAILED = 'No pudimos cerrar las sesiones. Probá de nuevo.';

// Las dos acciones se pueden llamar sin pasar por la página: cada una vuelve a exigir equipo de GymBrOS + aal2 (si no, 404).

/** Cambia la contraseña de la propia cuenta. Las llaves de acceso quedan: solo se borran al recuperar la cuenta por email (App). */
export async function changePasswordAction(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const { supabase } = await requirePlatformStaff();
  const parsed = z.object({ change: changePasswordSchema, codigo: totpCode }).safeParse({
    // Sin trim: los espacios son parte de la contraseña.
    change: { password: String(formData.get('password') ?? ''), confirm: String(formData.get('confirm') ?? '') },
    codigo: String(formData.get('codigo') ?? ''),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? PASSWORD_FAILED };

  // Con la sesión abierta no alcanza: quien encuentra la compu desbloqueada no puede cambiar la contraseña.
  const codeError = await reauthenticate(supabase, parsed.data.codigo);
  if (codeError) return { error: codeError };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.change.password });
  if (error) return { error: toAuthError(error, PASSWORD_FAILED) };
  return { ok: true };
}

/** Cierra todas las sesiones de la cuenta, también la de este dispositivo. */
// atajo: el pase ya emitido en otro dispositivo sirve hasta vencer (jwt_expiry, 1 h) y la pantalla lo avisa; cortarlo al instante pide que my_workspaces mire auth.sessions (migración, decisión del dueño).
export async function signOutEverywhereAction(): Promise<AccountState> {
  const { supabase } = await requirePlatformStaff();
  const { error } = await supabase.auth.signOut({ scope: 'global' });
  // Si falló, alguna sesión puede seguir abierta: se avisa en vez de mandar al login como si hubiera salido.
  if (error) return { error: SIGN_OUT_FAILED };
  redirect('/login');
}
