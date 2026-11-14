import type { NextRequest } from 'next/server';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { json, sameOrigin } from '../respond';

const UNAVAILABLE = 'Ahora no podemos usar la llave de acceso. Entrá con tu email y tu contraseña.';

// Paso 1 del ingreso con llave: pide el desafío a Auth desde el servidor (la Admin no tiene cliente de Supabase en el navegador).
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json(403, { error: UNAVAILABLE });

  const supabase = await createClient();
  const { data, error } = await supabase.auth.passkey.startAuthentication();
  // Llaves apagadas en el proyecto, límite de pedidos o Auth caído: mensaje amable, nunca el crudo.
  if (error || !data) return json(503, { error: toUserError(error, UNAVAILABLE) });
  return json(200, { challengeId: data.challenge_id, options: data.options });
}
