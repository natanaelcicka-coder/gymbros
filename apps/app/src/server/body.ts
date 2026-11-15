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
import { decryptField, rethrowConfigError } from '@gymbros/crypto';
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

/** "Mi progreso" de la persona logueada. El RLS limita las dos tablas a sus propias filas. */
// cache: la página y sus partes lo piden en el mismo render; así se lee y se descifra una sola vez.
export const getMyBody = cache(async (): Promise<MyBody> => {
  const supabase = await createClient();
  const [claims, profile, measurements] = await Promise.all([
    getClaims(),
    supabase.from('body_profiles').select('sex, consent_version, reminder_months').maybeSingle(),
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

  const sex = bodySexSchema.safeParse(profile.data?.sex);
  return {
    sex: sex.success ? sex.data : null,
    // Igualdad estricta: la base no sabe cuál es la versión vigente del texto (03 §5.12).
    consented: profile.data?.consent_version === BODY_CONSENT_VERSION,
    reminderMonths: profile.data?.reminder_months === 2 ? 2 : 1,
    entries,
    unreadable: broken.length,
    broken,
  };
});
