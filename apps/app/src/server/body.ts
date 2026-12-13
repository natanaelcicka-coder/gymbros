import 'server-only';
import { cache } from 'react';
import {
  BODY_CONSENT_VERSION,
  bodySexSchema,
  decodeBodyPayload,
  type BodyMeasures,
  type BodyReminderMonths,
  type BodyShape,
  type BodySex,
} from '@gymbros/core';
import { decryptField, encryptField, rethrowConfigError } from '@gymbros/crypto';
import { createClient, getClaims } from '@/lib/supabase/server';

export type BodyEntry = {
  id: string;
  measuredOn: string;
  measures: BodyMeasures;
  note: string | null;
  /** Ajustes de forma del maniquí con los que se guardó esta medición; neutra si no tenía. */
  shape: BodyShape;
};

export type MyBody = {
  sex: BodySex | null;
  /** Hay figura guardada pero no se pudo leer (clave que falta, cifrado ajeno): no se ofrece elegir otra. */
  sexUnreadable: boolean;
  consented: boolean;
  reminderMonths: BodyReminderMonths;
  /** De más vieja a más nueva. */
  entries: BodyEntry[];
  /** Filas que no se pudieron descifrar o validar, o que no son de esta persona. */
  unreadable: number;
  /** Esas mismas filas, para poder borrarlas desde la pantalla (la fecha va sin cifrar). De más nueva a más vieja. */
  broken: { id: string; measuredOn: string }[];
};

// El cifrado se ata al propósito, no a la persona: el dueño va adentro del texto que se cifra. Sin esto, quien consiga
// el cifrado de otra persona (un backup, un error de RLS) lo carga en su cuenta con la RPC y la app se lo muestra.
export const sealBodyPayload = (userId: string, payload: string) => `${userId}:${payload}`;

type SexRow = { sex: string | null; sex_encrypted: string | null } | null;

/** La figura guardada, descifrada. Con un cifrado roto o de otra persona, null (como si no hubiera elegido). */
export function readBodySex(row: SexRow, userId: string | undefined): BodySex | null {
  // atajo: lee también la columna en claro de las filas de antes del 14/12/2026; sacarlo cuando se borre `sex`.
  let text = row?.sex_encrypted ? null : row?.sex;
  if (row?.sex_encrypted && userId) {
    try {
      const plain = decryptField(row.sex_encrypted, 'body_sex');
      const mine = sealBodyPayload(userId, '');
      if (plain.startsWith(mine)) text = plain.slice(mine.length);
    } catch (cause) {
      rethrowConfigError(cause);
    }
  }
  const parsed = bodySexSchema.safeParse(text);
  return parsed.success ? parsed.data : null;
}

/**
 * Elige la figura de la persona logueada. A la base va solo el cifrado. Devuelve el error para traducir, o null.
 * La figura no se cambia: la RPC da ALREADY_EXISTS si ya había una, y como la base no compara cifrados, acá se
 * descifra la guardada; si es la misma, es un reintento del alta y no es error.
 */
export async function setMyBodySex(sex: BodySex): Promise<{ code?: string; message?: string } | null> {
  const claims = await getClaims();
  if (!claims) return { code: 'P0001', message: 'UNAUTHENTICATED' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_my_body_sex', {
    p_sex_encrypted: encryptField(sealBodyPayload(claims.sub, sex), 'body_sex'),
  });
  if (error?.message !== 'ALREADY_EXISTS') return error;

  const current = await supabase.from('body_profiles').select('sex, sex_encrypted').maybeSingle();
  if (current.error) return current.error;
  return readBodySex(current.data, claims.sub) === sex ? null : error;
}

/** "Mi progreso" de la persona logueada. El RLS limita las dos tablas a sus propias filas. */
// cache: la página y sus partes lo piden en el mismo render; así se lee y se descifra una sola vez.
export const getMyBody = cache(async (): Promise<MyBody> => {
  const supabase = await createClient();
  const [claims, profile, measurements] = await Promise.all([
    getClaims(),
    supabase.from('body_profiles').select('sex, sex_encrypted, consent_version, reminder_months').maybeSingle(),
    // atajo: muestra las últimas 1000 (PostgREST corta ahí y, de más vieja a más nueva, se perdían las de hoy);
    // paginar si alguien llega (son casi 3 años cargando todos los días).
    supabase
      .from('body_measurements')
      .select('id, measured_on, payload_encrypted')
      .order('measured_on', { ascending: false })
      .limit(1000),
  ]);
  // Una lectura fallida no puede verse como "todavía no cargaste nada": va a error.tsx. Solo el código, sin datos.
  const error = profile.error ?? measurements.error;
  if (error) throw new Error(`getMyBody failed: ${error.code}`);

  // Sin sesión el RLS no devuelve filas; el prefijo vacío no se usa nunca.
  const mine = claims ? sealBodyPayload(claims.sub, '') : null;
  const entries: BodyEntry[] = [];
  const broken: MyBody['broken'] = [];
  for (const row of measurements.data ?? []) {
    let decoded: ReturnType<typeof decodeBodyPayload> = null;
    try {
      const text = decryptField(row.payload_encrypted, 'body_measurement');
      // Un cifrado válido pero de otra persona (o sin dueño) no se muestra: cuenta como ilegible.
      if (mine && text.startsWith(mine)) decoded = decodeBodyPayload(text.slice(mine.length));
    } catch (cause) {
      // Sin claves no se lee ninguna fila: eso es un error de configuración, no una medición rota.
      rethrowConfigError(cause);
    }
    if (decoded) entries.push({ id: row.id, measuredOn: row.measured_on, ...decoded });
    else broken.push({ id: row.id, measuredOn: row.measured_on });
  }
  entries.reverse();

  const sex = readBodySex(profile.data, claims?.sub);
  return {
    sex,
    // La base exige sex o sex_encrypted en cada fila: fila sin figura legible es una figura que no se pudo leer.
    sexUnreadable: profile.data !== null && sex === null,
    // Igualdad estricta: la base no sabe cuál es la versión vigente del texto (03 §5.14).
    consented: profile.data?.consent_version === BODY_CONSENT_VERSION,
    reminderMonths: profile.data?.reminder_months === 2 ? 2 : 1,
    entries,
    unreadable: broken.length,
    broken,
  };
});
