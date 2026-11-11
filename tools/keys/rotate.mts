// Rotación de claves de cifrado por campo (T56).
//
// Uso:
//   FIELD_ENC_KEYS='{"vieja":"…","nueva":"…"}' FIELD_ENC_ACTIVE_KEY=nueva \
//   SUPABASE_SECRET_KEY=… NEXT_PUBLIC_SUPABASE_URL=… pnpm rotate-keys -- --dry-run
//   … pnpm rotate-keys
//
// Es reanudable: cada corrida recifra solo lo que quedó con una clave vieja.
// Los logs no llevan valores: solo conteos y el id de la fila que falló.
import { createClient } from '@supabase/supabase-js';
import { decryptField, encryptField, needsRotation, type Purpose } from '@gymbros/crypto';

const TARGETS: { table: string; column: string; purpose: Purpose }[] = [
  { table: 'gym_members', column: 'phone_encrypted', purpose: 'phone' },
  { table: 'gym_members', column: 'email_encrypted', purpose: 'email' },
  { table: 'user_contacts', column: 'value_encrypted', purpose: 'phone' },
  { table: 'support_notes', column: 'body_encrypted', purpose: 'support_note' },
];

const BATCH = 200;
const dryRun = process.argv.includes('--dry-run');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY.');
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });
let rotated = 0;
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
      if (!value || !needsRotation(value)) continue;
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

console.log(`${dryRun ? '[dry-run] ' : ''}Recifrados: ${rotated}`);
if (changed > 0) console.log(`Cambiaron durante la corrida (se recifran en la próxima): ${changed}`);
if (failed.length > 0) {
  console.error(`Fallaron ${failed.length} filas (se pueden reintentar):`);
  for (const id of failed.slice(0, 20)) console.error(`  ${id}`);
  process.exit(2);
}
