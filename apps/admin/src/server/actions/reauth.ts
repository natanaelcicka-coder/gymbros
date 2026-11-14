'use server';

import { toAuthError } from '@/lib/errors';
import { requirePlatformStaff } from '@/server/guard';

export type ReauthPasskeyStart = {
  error?: string;
  challengeId?: string;
  options?: PublicKeyCredentialRequestOptionsJSON;
};

const UNAVAILABLE = 'Ahora no podemos usar la llave de acceso. Confirmá con el código.';

/** Paso 1 de confirmar con llave: el desafío de un solo uso. La firma viaja con el formulario y la verifica reauthenticate(). */
export async function startReauthPasskeyAction(): Promise<ReauthPasskeyStart> {
  const { supabase } = await requirePlatformStaff();
  const { data, error } = await supabase.auth.passkey.startAuthentication();
  if (error || !data) return { error: toAuthError(error, UNAVAILABLE) };
  return { challengeId: data.challenge_id, options: data.options as PublicKeyCredentialRequestOptionsJSON };
}
