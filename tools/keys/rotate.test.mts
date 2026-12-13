// Correr:  node --conditions=react-server --test tools/keys/rotate.test.mts
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { _resetKeyRing, decryptField, decryptFile, encryptField, encryptFile } from '@gymbros/crypto';
import { isLegacyPlain, nextValue, rotateFields, rotateMedicalFiles } from './rotate.mts';

const KEYS = { vieja: randomBytes(32).toString('base64'), nueva: randomBytes(32).toString('base64') };
const PLAIN = Buffer.from('%PDF-1.7 apto de prueba');

function useKeys(active: string, keys: Record<string, string> = KEYS) {
  process.env.FIELD_ENC_KEYS = JSON.stringify(keys);
  process.env.FIELD_ENC_ACTIVE_KEY = active;
  process.env.BLIND_INDEX_KEY = randomBytes(32).toString('base64');
  _resetKeyRing();
}

let files: Map<string, Buffer>;
let uploads: string[];
// La fila "a-rota" apunta a un archivo que no está: la descarga falla y tiene que seguir con las otras.
const rows = [
  { id: 'a-rota', file_path: 'g/m/rota.bin' },
  { id: 'b-vieja', file_path: 'g/m/vieja.bin' },
  { id: 'c-nueva', file_path: 'g/m/nueva.bin' },
];

const db = {
  from() {
    let after = '';
    const query = {
      select: () => query,
      not: () => query,
      order: () => query,
      limit: () => query,
      gt(_column: string, id: string) {
        after = id;
        return query;
      },
      then: (resolve: (result: unknown) => void) => resolve({ data: rows.filter((r) => r.id > after), error: null }),
    };
    return query;
  },
  storage: {
    from: () => ({
      async download(path: string) {
        const file = files.get(path);
        return file
          ? { data: new Blob([new Uint8Array(file)]), error: null }
          : { data: null, error: new Error('no está') };
      },
      async upload(path: string, body: Buffer, options: { upsert: boolean }) {
        assert.equal(options.upsert, true);
        uploads.push(path);
        files.set(path, body);
        return { error: null };
      },
    }),
  },
} as unknown as SupabaseClient;

beforeEach(() => {
  useKeys('vieja');
  const old = encryptFile(PLAIN);
  useKeys('nueva');
  files = new Map([
    ['g/m/vieja.bin', old],
    ['g/m/nueva.bin', encryptFile(PLAIN)],
  ]);
  uploads = [];
});

test('recifra solo el archivo con clave vieja y cuenta el que no pudo bajar', async () => {
  const current = files.get('g/m/nueva.bin');
  const result = await rotateMedicalFiles(db, { dryRun: false, verify: false });

  assert.deepEqual(result, {
    rotated: 1,
    checked: 0,
    pending: 0,
    failed: ['medical_clearances:a-rota (no se pudo bajar)'],
  });
  assert.deepEqual(uploads, ['g/m/vieja.bin']);
  assert.equal(files.get('g/m/nueva.bin'), current);

  // Ya sin la clave vieja el archivo recifrado se abre, y una segunda corrida no toca nada.
  useKeys('nueva', { nueva: KEYS.nueva });
  assert.deepEqual(decryptFile(files.get('g/m/vieja.bin')!), PLAIN);
  assert.equal((await rotateMedicalFiles(db, { dryRun: false, verify: false })).rotated, 0);
  assert.equal((await rotateMedicalFiles(db, { dryRun: false, verify: true })).pending, 0);
  assert.equal(uploads.length, 1);
});

test('--dry-run cuenta y no sube nada', async () => {
  const result = await rotateMedicalFiles(db, { dryRun: true, verify: false });
  assert.equal(result.rotated, 1);
  assert.deepEqual(uploads, []);
});

test('--verify avisa lo pendiente sin escribir, y falla si la clave del archivo ya no está', async () => {
  const result = await rotateMedicalFiles(db, { dryRun: false, verify: true });
  assert.deepEqual(result, {
    rotated: 0,
    checked: 2,
    pending: 1,
    failed: ['medical_clearances:a-rota (no se pudo bajar)'],
  });
  assert.deepEqual(uploads, []);

  useKeys('nueva', { nueva: KEYS.nueva });
  const retired = await rotateMedicalFiles(db, { dryRun: false, verify: true });
  assert.deepEqual(retired.failed, ['medical_clearances:a-rota (no se pudo bajar)', 'medical_clearances:b-vieja']);
  assert.equal(retired.checked, 1);
});

test('textos del staff: cifra lo viejo en claro, deja las marcas del sistema y lo ya cifrado con la clave activa', () => {
  useKeys('nueva');
  const plain = nextValue('Se muda de barrio', 'staff_text');
  assert.ok(plain);
  assert.equal(decryptField(plain, 'staff_text'), 'Se muda de barrio');
  // Idempotente: lo que ya está cifrado con la activa no se toca.
  assert.equal(nextValue(plain, 'staff_text'), null);
  assert.equal(nextValue('Pausa del plan', 'staff_text'), null);
  assert.equal(isLegacyPlain('Pausa del plan', 'staff_text'), false);
  // El recargo automático y el pase entre sedes de una cadena también los escribe el sistema.
  assert.equal(isLegacyPlain('Recargo automático por mora', 'staff_text'), false);
  assert.equal(isLegacyPlain('Transferencia a otro gimnasio de la cadena', 'staff_text'), false);
  assert.equal(isLegacyPlain('Se muda', 'staff_text'), true);
  // Un teléfono no es texto del staff: nunca se cifra "por estar en claro".
  assert.equal(isLegacyPlain('+5491112345678', 'phone'), false);
});

test('textos del staff: lo cifrado con una clave vieja se recifra con la activa', () => {
  useKeys('vieja');
  const old = encryptField('Error de carga', 'staff_text');
  useKeys('nueva');
  const next = nextValue(old, 'staff_text');
  assert.ok(next?.startsWith('v1:nueva:'));
  assert.equal(decryptField(next!, 'staff_text'), 'Error de carga');
});

test('textos del staff: recorre y actualiza una tabla cuya clave no es id (payment_voids)', async () => {
  useKeys('nueva');
  const voids = [
    { payment_id: 'p1', reason: 'Sobraba' },
    { payment_id: 'p2', reason: encryptField('Duplicado', 'staff_text') },
  ];
  // Como PostgREST: pedir una columna que la tabla no tiene es un error.
  const pick = (row: Record<string, string>, columns: string) => {
    const out: Record<string, string> = {};
    for (const column of columns.split(',').map((c) => c.trim())) {
      if (!(column in row)) throw new Error(`column "${column}" does not exist`);
      out[column] = row[column]!;
    }
    return out;
  };
  const fake = {
    from() {
      const filters: [string, string][] = [];
      let after = '';
      let patch: Record<string, string> | null = null;
      let columns = '';
      const run = () => {
        try {
          const hit = voids.filter((r) => r.payment_id > after && filters.every(([c, v]) => r[c as 'reason'] === v));
          if (patch) for (const r of hit) Object.assign(r, patch);
          return { data: hit.map((r) => pick(r, columns)), error: null };
        } catch (error) {
          return { data: null, error };
        }
      };
      const query = {
        select(cols: string) {
          columns = cols;
          return query;
        },
        update(values: Record<string, string>) {
          patch = values;
          return query;
        },
        eq(column: string, value: string) {
          filters.push([column, value]);
          return query;
        },
        gt(_column: string, id: string) {
          after = id;
          return query;
        },
        not: () => query,
        order: () => query,
        limit: () => query,
        then: (resolve: (result: unknown) => void) => resolve(run()),
      };
      return query;
    },
  } as unknown as SupabaseClient;

  const result = await rotateFields(fake, { dryRun: false, verify: false }, [
    { table: 'payment_voids', column: 'reason', purpose: 'staff_text', pk: 'payment_id' },
  ]);
  assert.deepEqual(result, { rotated: 1, checked: 0, pending: 0, changed: 0, failed: [] });
  assert.equal(decryptField(voids[0]!.reason, 'staff_text'), 'Sobraba');
});
