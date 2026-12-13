// Rotación de claves de cifrado por campo (T56).
//
// Uso:
//   FIELD_ENC_KEYS='{"vieja":"…","nueva":"…"}' FIELD_ENC_ACTIVE_KEY=nueva \
//   SUPABASE_SECRET_KEY=… NEXT_PUBLIC_SUPABASE_URL=… pnpm rotate-keys -- --dry-run
//   … pnpm rotate-keys
//   … pnpm rotate-keys -- --verify   (simulacro de restore: descifra todo, no escribe)
//
// Recorre las columnas cifradas y los archivos de apto del bucket `medical`.
// Es reanudable: cada corrida recifra solo lo que quedó con una clave vieja.
// También cifra los textos libres del staff que quedaron en claro de antes de 20261213040001 (D13):
// correrlo una vez al publicar, aunque no se rote ninguna clave (sin rotar, solo cifra lo que está en claro).
// Los logs no llevan valores: solo conteos y el id de la fila que falló.
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  decryptField,
  decryptFile,
  encryptField,
  encryptFile,
  isEncryptedField,
  needsRotation,
  type Purpose,
} from '@gymbros/crypto';

type Target = {
  table: string;
  column: string;
  purpose: Purpose;
  /** Clave primaria, si no es `id`. */
  pk?: string;
  /** Solo las filas de estas acciones (auditoría). */
  actions?: string[];
};

// Las anota el sistema (y la lógica compara algunas: reanudar una pausa, quitar un pase): quedan en claro.
const SYSTEM_TEXTS = new Set([
  'Baja del plan',
  'Pausa del plan',
  'Pase libre',
  'Cambio de plan',
  'Recargo automático por mora',
  'Transferencia a otro gimnasio de la cadena',
]);

const TARGETS: Target[] = [
  { table: 'gym_members', column: 'phone_encrypted', purpose: 'phone' },
  { table: 'gym_members', column: 'email_encrypted', purpose: 'email' },
  { table: 'user_contacts', column: 'value_encrypted', purpose: 'phone' },
  // Copia del cifrado de user_contacts; al aprobar el pedido pasa tal cual a gym_members.
  { table: 'gym_join_requests', column: 'phone_encrypted', purpose: 'phone' },
  { table: 'support_notes', column: 'body_encrypted', purpose: 'support_note' },
  // Textos libres del staff (D13). Pagos, anulaciones, auditoría y cuotas anuladas son inmutables: la base deja
  // cambiar solo esta columna, con la secret key y hacia un cifrado.
  { table: 'payments', column: 'notes', purpose: 'staff_text' },
  { table: 'payment_voids', column: 'reason', purpose: 'staff_text', pk: 'payment_id' },
  { table: 'invoices', column: 'void_reason', purpose: 'staff_text' },
  { table: 'memberships', column: 'cancel_reason', purpose: 'staff_text' },
  { table: 'admin_access_grants', column: 'reason', purpose: 'staff_text' },
  { table: 'promo_codes', column: 'note', purpose: 'staff_text' },
  // Los que faltaban (20261213070001). Ajustes e historial de estados son inmutables como los pagos.
  { table: 'invoice_adjustments', column: 'reason', purpose: 'staff_text' },
  { table: 'gym_status_events', column: 'reason', purpose: 'staff_text' },
  { table: 'saas_invoices', column: 'void_reason', purpose: 'staff_text' },
  {
    table: 'audit_logs',
    column: 'reason',
    purpose: 'staff_text',
    actions: [
      'payment.void',
      'invoice.void',
      'membership.cancel',
      'member.archive',
      'admin.access_grant',
      'admin.reveal_phone',
      'member.unlink',
      'member.number',
      'admin.gym_plan',
      'admin.gym_trial',
      'admin.gym_price',
      'admin.early_access',
      'admin.gym_status',
      'admin.saas_invoice_void',
      'admin.roadmap_option',
    ],
  },
];
// atajo: el motivo de un acceso también va en el aviso a los dueños (notifications/notification_deliveries.payload);
// lo viejo en claro y lo cifrado con una clave retirada ahí no se tocan, y la limpieza diaria los borra a los 180 días.

/** Texto del staff que quedó en claro de antes del cifrado (y que no es una marca del sistema). */
export const isLegacyPlain = (value: string, purpose: Purpose) =>
  purpose === 'staff_text' && !isEncryptedField(value) && !SYSTEM_TEXTS.has(value);

/** El valor nuevo para la fila: el texto en claro, cifrado; lo de una clave vieja, recifrado; si no, null (queda). */
export function nextValue(value: string, purpose: Purpose): string | null {
  if (purpose === 'staff_text' && !isEncryptedField(value)) {
    return isLegacyPlain(value, purpose) ? encryptField(value, purpose) : null;
  }
  return needsRotation(value) ? encryptField(decryptField(value, purpose), purpose) : null;
}

const BATCH = 200;

/**
 * Archivos de apto: recifra los que no están con la clave activa. Con `verify` solo los abre.
 * Un archivo que falla no corta los demás: vuelve en `failed` como `medical_clearances:<id>`.
 */
export async function rotateMedicalFiles(db: SupabaseClient, { dryRun, verify }: { dryRun: boolean; verify: boolean }) {
  const bucket = db.storage.from('medical');
  const result = { rotated: 0, checked: 0, pending: 0, failed: [] as string[] };
  let lastId: string | null = null;
  for (;;) {
    let query = db
      .from('medical_clearances')
      .select('id, file_path')
      .not('file_path', 'is', null)
      .order('id')
      .limit(BATCH);
    if (lastId) query = query.gt('id', lastId);

    const { data, error } = await query;
    if (error) throw new Error(`No se pudo leer medical_clearances: ${error.message}`);
    const rows = (data ?? []) as { id: string; file_path: string }[];

    for (const row of rows) {
      lastId = row.id;
      try {
        const { data: blob, error: downloadError } = await bucket.download(row.file_path);
        // Un archivo que no bajó no depende de la clave (Storage sin restaurar, archivo borrado): se marca aparte.
        if (downloadError) {
          result.failed.push(`medical_clearances:${row.id} (no se pudo bajar)`);
          continue;
        }
        const encrypted = Buffer.from(await blob.arrayBuffer());
        // Descifrar primero: valida el formato y prueba que la clave que dice el archivo está y sirve.
        const plain = decryptFile(encrypted);
        // atajo: lee el id de clave del encabezado de encryptFile (GBF1 | largo | id); si el formato cambia, exportarlo desde @gymbros/crypto.
        const keyId = encrypted.subarray(5, 5 + encrypted[4]!).toString('utf8');
        const current = keyId === process.env.FIELD_ENC_ACTIVE_KEY;
        if (verify) {
          result.checked++;
          if (!current) result.pending++;
          continue;
        }
        if (current) continue;
        if (!dryRun) {
          // atajo: si la app borra el archivo entre la bajada y la subida, el upsert lo recrea huérfano; la app nunca pisa un archivo, así que no se pierde nada.
          const { error: uploadError } = await bucket.upload(row.file_path, encryptFile(plain), {
            contentType: 'application/octet-stream',
            upsert: true,
          });
          if (uploadError) throw uploadError;
        }
        result.rotated++;
      } catch {
        result.failed.push(`medical_clearances:${row.id}`);
      }
    }
    if (rows.length < BATCH) break;
  }
  return result;
}

/**
 * Columnas cifradas: recifra lo de una clave vieja y cifra los textos del staff en claro. Con `verify` solo descifra.
 * Una fila que falla no corta las demás: vuelve en `failed` como `<tabla>:<pk>`.
 */
export async function rotateFields(
  db: SupabaseClient,
  { dryRun, verify }: { dryRun: boolean; verify: boolean },
  targets: Target[] = TARGETS,
) {
  // pending: en --verify, lo que descifra bien pero sigue con una clave anterior (o en claro).
  // changed: filas que la app modificó mientras corría el script.
  const result = { rotated: 0, checked: 0, pending: 0, changed: 0, failed: [] as string[] };

  for (const target of targets) {
    const pk = target.pk ?? 'id';
    let lastId: string | number | null = null;
    for (;;) {
      let query = db
        .from(target.table)
        .select(`${pk}, ${target.column}`)
        .not(target.column, 'is', null)
        .order(pk)
        .limit(BATCH);
      if (target.actions) query = query.in('action', target.actions);
      if (lastId !== null) query = query.gt(pk, lastId);

      const { data, error } = await query;
      if (error) {
        throw new Error(`No se pudo leer ${target.table}: ${error.message}`);
      }
      const rows = (data ?? []) as unknown as Record<string, string>[];
      if (rows.length === 0) break;

      for (const row of rows) {
        lastId = row[pk]!;
        const value = row[target.column];
        if (!value) continue;
        if (target.purpose === 'staff_text' && !isEncryptedField(value)) {
          // En claro: en --verify cuenta como pendiente; si no, se cifra abajo (o queda, si es una marca del sistema).
          if (!isLegacyPlain(value, target.purpose)) continue;
          if (verify) {
            result.pending++;
            continue;
          }
        } else if (verify) {
          // El id de la clave puede coincidir con bytes distintos: solo descifrar prueba que la clave sirve.
          try {
            decryptField(value, target.purpose);
            result.checked++;
            if (needsRotation(value)) result.pending++;
          } catch {
            result.failed.push(`${target.table}:${row[pk]}`);
          }
          continue;
        }
        try {
          const next = nextValue(value, target.purpose);
          if (next === null) continue;
          if (!dryRun) {
            // Solo si el valor sigue siendo el que leímos: si la app lo cambió en el medio,
            // no se pisa con el viejo recifrado; queda para la próxima corrida.
            const { data: updated, error: updateError } = await db
              .from(target.table)
              .update({ [target.column]: next })
              .eq(pk, row[pk]!)
              .eq(target.column, value)
              .select(pk);
            if (updateError) throw updateError;
            if (!updated || updated.length === 0) {
              result.changed++;
              continue;
            }
          }
          result.rotated++;
        } catch {
          result.failed.push(`${target.table}:${row[pk]}`);
        }
      }
      if (rows.length < BATCH) break;
    }
  }

  return result;
}

// El test importa rotateMedicalFiles y rotateFields: el recorrido de la base solo corre cuando se ejecuta el script.
// import.meta.main recién existe en Node 24.2 y el repo acepta >=24: se compara la ruta a mano.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dryRun = process.argv.includes('--dry-run');
  const verify = process.argv.includes('--verify');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY.');
    process.exit(1);
  }

  const db = createClient(url, key, { auth: { persistSession: false } });
  const fields = await rotateFields(db, { dryRun, verify }).catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
  const { rotated, checked, changed, failed } = fields;
  let { pending } = fields;

  const files = await rotateMedicalFiles(db, { dryRun, verify });
  failed.push(...files.failed);
  pending += files.pending;

  if (verify) {
    console.log(`Verificados: ${checked}`);
    console.log(`Archivos de apto verificados: ${files.checked}`);
    console.log(`Pendientes de recifrar: ${pending}`);
    if (pending > 0)
      console.log('Siguen con una clave anterior o en claro: corré la rotación y no retires claves de FIELD_ENC_KEYS.');
  } else {
    console.log(`${dryRun ? '[dry-run] ' : ''}Recifrados o cifrados por primera vez: ${rotated}`);
    console.log(`${dryRun ? '[dry-run] ' : ''}Archivos de apto recifrados: ${files.rotated}`);
  }
  if (changed > 0) console.log(`Cambiaron durante la corrida (se recifran en la próxima): ${changed}`);
  if (failed.length > 0) {
    console.error(`Fallaron ${failed.length} filas o archivos (se pueden reintentar):`);
    for (const id of failed.slice(0, 20)) console.error(`  ${id}`);
    process.exit(2);
  }
  if (verify && checked === 0) {
    console.error('No hay ninguna fila cifrada: un restore vacío no prueba nada.');
    process.exit(1);
  }
}
