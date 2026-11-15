'use server';

// "Mi progreso": medidas corporales de la persona. Son datos de salud: acá no se loguea nada
// y a la base solo viaja el cifrado.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  BODY_CONSENT_VERSION,
  BODY_EXTRAS,
  BODY_LIMITS,
  BODY_ZONES,
  bodyMeasurementInputSchema,
  bodyReminderMonthsSchema,
  bodySexSchema,
  bodyShapeFor,
  encodeBodyPayload,
  type BodyMeasures,
} from '@gymbros/core';
import { encryptField } from '@gymbros/crypto';
import { bodySexError, toUserError } from '@/lib/errors';
import { field } from '@/lib/form';
import { createClient, getClaims } from '@/lib/supabase/server';
import { sealBodyPayload } from '@/server/body';

export type BodyState = { error?: string; ok?: boolean };

const MEASURE_KEYS = Object.keys(BODY_LIMITS) as (keyof BodyMeasures)[];
// Solo dígitos, con coma o punto decimal ("78,5"). Number() a secas también entiende "0x64" y "1e2".
const toNumber = (text: string) => (/^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : Number.NaN);
// Un ajuste de forma que no viene es 0 ("Normal"); si viene, un entero escrito con dígitos. Lo demás da NaN y lo frena Zod.
const toLevel = (text: string) => (text === '' ? 0 : /^-?\d+$/.test(text) ? Number(text) : Number.NaN);

const done = (): BodyState => {
  revalidatePath('/progreso');
  return { ok: true };
};

export async function setBodySexAction(_prev: BodyState, formData: FormData): Promise<BodyState> {
  const parsed = bodySexSchema.safeParse(field(formData, 'sex'));
  if (!parsed.success) return { error: 'Elegí tu figura: femenino o masculino.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_my_body_sex', { p_sex: parsed.data });
  if (error) return { error: bodySexError(error) };
  return done();
}

export async function giveBodyConsentAction(_prev: BodyState, _formData: FormData): Promise<BodyState> {
  const supabase = await createClient();
  // La versión la pone el servidor: es la del texto que la pantalla acaba de mostrar.
  const { error } = await supabase.rpc('give_my_body_consent', { p_version: BODY_CONSENT_VERSION });
  if (error) return { error: toUserError(error).message };
  return done();
}

export async function saveBodyMeasurementAction(_prev: BodyState, formData: FormData): Promise<BodyState> {
  // Un campo vacío o que no es un número da NaN y sale con el mensaje de esa medida.
  const typed = Object.fromEntries(MEASURE_KEYS.map((key) => [key, toNumber(field(formData, key).trim())]));
  const parsed = bodyMeasurementInputSchema.safeParse({
    ...typed,
    // El navegador cuenta cada salto de línea como 1 (maxLength) pero lo manda como \r\n: sin esto, 280 no entran.
    note: field(formData, 'note').replace(/\r\n/g, '\n') || undefined,
    measuredOn: field(formData, 'measuredOn') || undefined,
    // Ocho campos del formulario, shape_<zona>_<muscle|fat>, y los de "Más partes", shape_<parte>.
    shape: {
      ...Object.fromEntries(
        BODY_ZONES.map((zone) => [
          zone,
          {
            muscle: toLevel(field(formData, `shape_${zone}_muscle`).trim()),
            fat: toLevel(field(formData, `shape_${zone}_fat`).trim()),
          },
        ]),
      ),
      extras: Object.fromEntries(BODY_EXTRAS.map((part) => [part, toLevel(field(formData, `shape_${part}`).trim())])),
    },
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá las medidas.' };
  // La tolerancia de "un solo decimal" deja pasar 78.5000000001: se guarda 78.5.
  const measures = Object.fromEntries(
    MEASURE_KEYS.map((key) => [key, Math.round(parsed.data[key] * 10) / 10]),
  ) as BodyMeasures;

  // El dueño va adentro del cifrado (ver sealBodyPayload): sale de la sesión verificada, nunca del formulario.
  const claims = await getClaims();
  if (!claims) return { error: toUserError({ code: 'P0001', message: 'UNAUTHENTICATED' }).message };

  const supabase = await createClient();
  // La base acepta cualquier consentimiento no nulo: que sea el del texto vigente se controla acá (03 §5.14).
  const profile = await supabase.from('body_profiles').select('consent_version, sex').maybeSingle();
  if (profile.error) return { error: toUserError(profile.error).message };
  if (profile.data?.consent_version !== BODY_CONSENT_VERSION) {
    return { error: toUserError({ code: 'P0001', message: 'BODY_CONSENT_REQUIRED' }).message };
  }
  // En la figura masculina no hay busto: aunque llegue un valor, se guarda en 0.
  const shape = profile.data.sex === 'female' ? parsed.data.shape : bodyShapeFor('male', parsed.data.shape);

  const { error } = await supabase.rpc('log_my_body_measurement', {
    // En la base queda solo el cifrado. Sin claves lanza CryptoConfigError: es nuestro, no un dato mal cargado.
    p_payload_encrypted: encryptField(
      sealBodyPayload(claims.sub, encodeBodyPayload(measures, parsed.data.note, shape)),
      'body_measurement',
    ),
    p_measured_on: parsed.data.measuredOn,
  });
  if (error) return { error: toUserError(error).message };
  return done();
}

export async function deleteBodyMeasurementAction(_prev: BodyState, formData: FormData): Promise<BodyState> {
  const parsed = z.uuid().safeParse(field(formData, 'id'));
  if (!parsed.success) return { error: 'No pudimos identificar la medición.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_my_body_measurement', { p_id: parsed.data });
  if (error) return { error: toUserError(error).message };
  return done();
}

export async function setBodyReminderAction(_prev: BodyState, formData: FormData): Promise<BodyState> {
  const parsed = bodyReminderMonthsSchema.safeParse(Number(field(formData, 'months')));
  if (!parsed.success) return { error: 'Elegí cada 1 o cada 2 meses.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_my_body_reminder', { p_months: parsed.data });
  if (error) return { error: toUserError(error).message };
  return done();
}

/** Retirar el consentimiento borra todas las mediciones (lo hace la RPC en una transacción). */
export async function withdrawBodyConsentAction(_prev: BodyState, _formData: FormData): Promise<BodyState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('withdraw_my_body_consent');
  if (error) return { error: toUserError(error).message };
  return done();
}
