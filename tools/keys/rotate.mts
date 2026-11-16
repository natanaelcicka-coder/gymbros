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
// Los logs no llevan valores: solo conteos y el id de la fila que falló.
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decryptField, decryptFile, encryptField, encryptFile, needsRotation, type Purpose } from '@gymbros/crypto';

const TARGETS: { table: string; column: string; purpose: Purpose }[] = [
  { table: 'gym_members', column: 'phone_encrypted', purpose: 'phone' },
  { table: 'gym_members', column: 'email_encrypted', purpose: 'email' },
  { table: 'user_contacts', column: 'value_encrypted', purpose: 'phone' },
  // Copia del cifrado de user_contacts; al aprobar el pedido pasa tal cual a gym_members.
  { table: 'gym_join_requests', column: 'phone_encrypted', purpose: 'phone' },
  { table: 'support_notes', column: 'body_encrypted', purpose: 'support_note' },
  { table: 'body_measurements', column: 'payload_encrypted', purpose: 'body_measurement' },
];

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

// El test importa rotateMedicalFiles: el recorrido de la base solo corre cuando se ejecuta el script.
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
  let rotated = 0;
  let checked = 0;
  let pending = 0; // en --verify: lo que descifra bien pero sigue con una clave anterior
  let changed = 0; // filas que la app modificó mientras corría el script
  const failed: string[] = [];

  for (const target of TARGETS) {
    let lastId: string | null = null;
    for (;;) {
      let query = db
        .from(target.table)
        .select(`id, ${target.column}`)
        .not(target.column, 'is', null)
        .order('id')
        .limit(BATCH);
      if (lastId) query = query.gt('id', lastId);

      const { data, error } = await query;
      if (error) {
        console.error(`No se pudo leer ${target.table}: ${error.message}`);
        process.exit(1);
      }
      const rows = (data ?? []) as unknown as Record<string, string>[];
      if (rows.length === 0) break;

      for (const row of rows) {
        lastId = row.id;
        const value = row[target.column];
        if (!value) continue;
        if (verify) {
          // El id de la clave puede coincidir con bytes distintos: solo descifrar prueba que la clave sirve.
          try {
            decryptField(value, target.purpose);
            checked++;
            if (needsRotation(value)) pending++;
          } catch {
            failed.push(`${target.table}:${row.id}`);
          }
          continue;
        }
        if (!needsRotation(value)) continue;
        try {
          const next = encryptField(decryptField(value, target.purpose), target.purpose);
          if (!dryRun) {
            // Solo si el valor sigue siendo el que leímos: si la app lo cambió en el medio,
            // no se pisa con el viejo recifrado; queda para la próxima corrida.
            const { data: updated, error: updateError } = await db
              .from(target.table)
              .update({ [target.column]: next })
              .eq('id', row.id)
              .eq(target.column, value)
              .select('id');
            if (updateError) throw updateError;
            if (!updated || updated.length === 0) {
              changed++;
              continue;
            }
          }
          rotated++;
        } catch {
          failed.push(`${target.table}:${row.id}`);
        }
      }
      if (rows.length < BATCH) break;
    }
  }

  const files = await rotateMedicalFiles(db, { dryRun, verify });
  failed.push(...files.failed);
  pending += files.pending;

  if (verify) {
    console.log(`Verificados: ${checked}`);
    console.log(`Archivos de apto verificados: ${files.checked}`);
    console.log(`Pendientes de recifrar: ${pending}`);
    if (pending > 0) console.log('Siguen con una clave anterior: no la retires de FIELD_ENC_KEYS.');
  } else {
    console.log(`${dryRun ? '[dry-run] ' : ''}Recifrados: ${rotated}`);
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
