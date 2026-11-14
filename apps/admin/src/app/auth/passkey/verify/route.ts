import type { NextRequest } from 'next/server';
import { passkeyVerifySchema } from '@gymbros/core';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { json, sameOrigin } from '../respond';

// Una respuesta real pesa cerca de 1 KB.
const MAX_BODY = 16_384;
// Un solo texto para todo: no se distingue "esa llave no existe" de "la firma no vale".
const FAILED = 'No pudimos entrar con esa llave de acceso. Probá de nuevo o entrá con tu contraseña.';

// Paso 2 del ingreso con llave: Auth verifica la firma y el cliente de servidor deja la sesión (aal1) en la cookie HttpOnly.
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json(403, { error: FAILED });

  const isJson = request.headers.get('content-type')?.toLowerCase().startsWith('application/json');
  // Si el pedido ya declara un cuerpo enorme, ni se lee.
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (!isJson || !(declared <= MAX_BODY)) return json(400, { error: FAILED });
  const raw = await request.text();
  let body: unknown = null;
  try {
    if (raw.length <= MAX_BODY) body = JSON.parse(raw);
  } catch {
    // No es JSON: lo rechaza el esquema.
  }
  const parsed = passkeyVerifySchema.safeParse(body);
  if (!parsed.success) return json(400, { error: FAILED });

  // El navegador pide PIN o huella, pero eso lo decide el cliente: acá se exige el bit UV que firmó el autenticador.
  const flags = Buffer.from(parsed.data.credential.response.authenticatorData, 'base64url')[32] ?? 0;
  if (!(flags & 0x04)) return json(401, { error: FAILED });

  const supabase = await createClient();
  const { error } = await supabase.auth.passkey.verifyAuthentication(parsed.data);
  if (error) return json(401, { error: toUserError(error, FAILED) });
  return json(200, { ok: true });
}
