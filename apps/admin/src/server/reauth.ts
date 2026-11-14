import 'server-only';
import { createClient as createProbeClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { passkeyVerifySchema } from '@gymbros/core';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Campo `codigo` de los formularios que piden reautenticación. */
export const totpCode = z.string().regex(/^\d{6}$/, 'El código son 6 números.');

// Una respuesta real de navigator.credentials.get() pesa cerca de 1 KB.
const MAX_PASSKEY = 16_384;
// Un solo texto: no se distingue "esa llave no existe" de "es de otra cuenta" ni de "la firma no vale".
const PASSKEY_FAILED = 'No pudimos confirmar con esa llave de acceso. Probá de nuevo o usá el código.';

/** Bit UV del authenticatorData: el autenticador pidió PIN o huella (el navegador lo puede saltear; esto no). */
export const userVerified = (authenticatorData: string) =>
  ((Buffer.from(authenticatorData, 'base64url')[32] ?? 0) & 0x04) !== 0;

/** Código TOTP nuevo del segundo factor verificado de la cuenta. */
export async function verifyTotp(supabase: Supabase, code: string) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.find((item) => item.status === 'verified');
  if (error || !factor) return 'Tu cuenta no tiene un segundo factor verificado.';
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  return verifyError ? 'El código no es válido o venció. Probá de nuevo.' : null;
}

/**
 * Firma de una llave de acceso de la PROPIA cuenta, con PIN o huella.
 * Auth solo verifica llaves iniciando sesión: se hace con un cliente aparte, sin cookies,
 * para no pisar la sesión aal2, y esa sesión de prueba se cierra enseguida.
 */
async function verifyPasskey(supabase: Supabase, raw: string) {
  let body: unknown = null;
  try {
    if (raw.length <= MAX_PASSKEY) body = JSON.parse(raw);
  } catch {
    // No es JSON: lo rechaza el esquema.
  }
  const parsed = passkeyVerifySchema.safeParse(body);
  if (!parsed.success || !userVerified(parsed.data.credential.response.authenticatorData)) return PASSKEY_FAILED;

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return PASSKEY_FAILED;

  const probe = createProbeClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    },
  );
  const { data, error } = await probe.auth.passkey.verifyAuthentication(parsed.data);
  // Si el cierre falla, la sesión de prueba queda sin dueño (su token nunca salió del servidor) hasta vencer.
  if (data?.session) await probe.auth.signOut({ scope: 'local' }).catch(() => undefined);
  if (error || data?.user?.id !== userId) return PASSKEY_FAILED;
  return null;
}

/**
 * Reautenticación: además de la sesión aal2, se pide un código TOTP nuevo o una llave de acceso (campo oculto `llave`).
 * La RPC no puede saber si se reingresó, así que se valida acá antes. Devuelve el mensaje de error, o null.
 */
export async function reauthenticate(supabase: Supabase, formData: FormData) {
  const passkey = formData.get('llave');
  if (typeof passkey === 'string' && passkey) return verifyPasskey(supabase, passkey);
  const code = totpCode.safeParse(formData.get('codigo') ?? '');
  if (!code.success) return code.error.issues[0]?.message ?? 'El código son 6 números.';
  return verifyTotp(supabase, code.data);
}
