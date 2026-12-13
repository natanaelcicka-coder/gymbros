// Correr:  node --conditions=react-server --test tools/keys/rotate.test.mts
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { _resetKeyRing, decryptField, decryptFile, encryptFile } from '@gymbros/crypto';
import { backfillBodySex, rotateMedicalFiles } from './rotate.mts';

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

// body_profiles en memoria: lo justo para el recorrido (filtra sex no nulo, pagina por user_id) y el update condicional.
type Profile = { user_id: string; sex: string | null; sex_encrypted: string | null };
function profilesDb(profiles: Profile[], { changeBeforeUpdate }: { changeBeforeUpdate?: string } = {}) {
  return {
    from() {
      let after = '';
      const filters: [string, unknown][] = [];
      let patch: Partial<Profile> | null = null;
      const query = {
        select: () => query,
        not: () => query,
        order: () => query,
        limit: () => query,
        gt(_column: string, id: string) {
          after = id;
          return query;
        },
        update(values: Partial<Profile>) {
          patch = values;
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        then(resolve: (result: unknown) => void) {
          if (!patch) {
            return resolve({ data: profiles.filter((p) => p.sex !== null && p.user_id > after), error: null });
          }
          // La app cambió la fila entre la lectura y el update: el filtro por el valor leído ya no la encuentra.
          if (changeBeforeUpdate) profiles.find((p) => p.user_id === changeBeforeUpdate)!.sex = 'otra';
          const hit = profiles.filter((p) => filters.every(([c, v]) => p[c as keyof Profile] === v));
          for (const p of hit) Object.assign(p, patch);
          return resolve({ data: hit.map((p) => ({ user_id: p.user_id })), error: null });
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

test('backfill del sexo: cifra lo que está en claro, vacía la columna y una segunda corrida no hace nada', async () => {
  const profiles: Profile[] = [
    { user_id: 'u1', sex: 'female', sex_encrypted: null },
    { user_id: 'u2', sex: null, sex_encrypted: 'v1:ya:cifrado:de:antes' },
    { user_id: 'u3', sex: 'male', sex_encrypted: null },
  ];
  const db = profilesDb(profiles);

  assert.deepEqual(await backfillBodySex(db, { dryRun: true }), { encrypted: 2, failed: [] });
  assert.equal(profiles[0]!.sex, 'female');

  assert.deepEqual(await backfillBodySex(db, { dryRun: false }), { encrypted: 2, failed: [] });
  assert.equal(profiles[0]!.sex, null);
  assert.equal(decryptField(profiles[0]!.sex_encrypted!, 'body_sex'), 'u1:female');
  assert.equal(decryptField(profiles[2]!.sex_encrypted!, 'body_sex'), 'u3:male');
  assert.equal(profiles[1]!.sex_encrypted, 'v1:ya:cifrado:de:antes');
  assert.ok(!JSON.stringify(profiles).includes('male'));

  assert.deepEqual(await backfillBodySex(db, { dryRun: false }), { encrypted: 0, failed: [] });
});

test('backfill del sexo: si la fila cambió en el medio no la pisa', async () => {
  const profiles: Profile[] = [{ user_id: 'u1', sex: 'female', sex_encrypted: null }];
  assert.deepEqual(await backfillBodySex(profilesDb(profiles, { changeBeforeUpdate: 'u1' }), { dryRun: false }), {
    encrypted: 0,
    failed: [],
  });
  assert.equal(profiles[0]!.sex_encrypted, null);
});
