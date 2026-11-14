'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { passkeyRegisterSchema } from '@gymbros/core';
import { toAuthError } from '@/lib/errors';
import { requirePlatformStaff } from '@/server/guard';
import { totpCode, verifyTotp } from '@/server/reauth';

export type PasskeyState = { error?: string; ok?: boolean };
export type PasskeyStartState = {
  error?: string;
  challengeId?: string;
  options?: PublicKeyCredentialCreationOptionsJSON;
};

const DEFAULT_NAME = 'Llave de acceso';
const ADD_FAILED = 'No pudimos agregar la llave de acceso. Probá de nuevo.';
const REMOVE_FAILED = 'No pudimos quitar la llave de acceso. Probá de nuevo.';

// Las tres acciones se pueden llamar sin pasar por la página: cada una vuelve a exigir equipo de GymBrOS + aal2 (si no, 404).

/** Paso 1 del alta: pide un código nuevo y recién ahí le pide el desafío a Auth (la Admin no tiene cliente de Supabase en el navegador). */
export async function startPasskeyAction(input: unknown): Promise<PasskeyStartState> {
  const { supabase } = await requirePlatformStaff();
  const parsed = z.object({ codigo: totpCode }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? ADD_FAILED };

  // Una llave nueva es otra forma de entrar a la cuenta: con la sesión abierta no alcanza, se pide un código nuevo.
  // Solo el código: dos ceremonias seguidas (firmar con una llave y crear otra) confunden más de lo que suman.
  const codeError = await verifyTotp(supabase, parsed.data.codigo);
  if (codeError) return { error: codeError };

  const { data, error } = await supabase.auth.passkey.startRegistration();
  if (error || !data) return { error: toAuthError(error, ADD_FAILED) };
  // El tipo de auth-js no calza con el del navegador (extensiones), pero lo que llega es el JSON que parsea parseCreationOptionsFromJSON.
  return { challengeId: data.challenge_id, options: data.options as PublicKeyCredentialCreationOptionsJSON };
}

/** Paso 2 del alta: Auth verifica la llave que creó el navegador contra el desafío del paso 1 y la guarda. */
export async function finishPasskeyAction(input: unknown): Promise<PasskeyState> {
  const { supabase } = await requirePlatformStaff();
  const parsed = passkeyRegisterSchema.safeParse(input);
  if (!parsed.success) return { error: ADD_FAILED };

  const { challengeId, credential, name } = parsed.data;
  const { data, error } = await supabase.auth.passkey.verifyRegistration({
    challengeId,
    // El esquema acepta transportes que auth-js todavía no lista en su tipo (WebAuthn pide dejarlos pasar).
    credential: credential as Parameters<typeof supabase.auth.passkey.verifyRegistration>[0]['credential'],
  });
  if (error || !data) return { error: toAuthError(error, ADD_FAILED) };
  // verifyRegistration no acepta nombre: se pone después. Si esto falla, la llave igual quedó agregada.
  await supabase.auth.passkey.update({ passkeyId: data.id, friendlyName: name || DEFAULT_NAME });

  revalidatePath('/configuracion');
  return { ok: true };
}

/** Baja: no pide código, quitar una forma de entrar es la dirección segura. Auth solo borra llaves de la propia cuenta. */
export async function removePasskeyAction(passkeyId: unknown): Promise<PasskeyState> {
  const { supabase } = await requirePlatformStaff();
  const parsed = z.uuid().safeParse(passkeyId);
  if (!parsed.success) return { error: REMOVE_FAILED };

  const { error } = await supabase.auth.passkey.delete({ passkeyId: parsed.data });
  if (error) return { error: toAuthError(error, REMOVE_FAILED) };

  revalidatePath('/configuracion');
  return { ok: true };
}
