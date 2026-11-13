import 'server-only';
import { z } from 'zod';
import type { createClient } from '@/lib/supabase/server';

/** Campo `codigo` de los formularios que piden reautenticación. */
export const totpCode = z.string().regex(/^\d{6}$/, 'El código son 6 números.');

/**
 * Reautenticación: además de la sesión aal2, se pide un código TOTP nuevo.
 * La RPC no puede saber si el código se reingresó, así que se valida acá antes.
 */
export async function reauthenticate(supabase: Awaited<ReturnType<typeof createClient>>, code: string) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.find((item) => item.status === 'verified');
  if (error || !factor) return 'Tu cuenta no tiene un segundo factor verificado.';
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  return verifyError ? 'El código no es válido o venció. Probá de nuevo.' : null;
}
