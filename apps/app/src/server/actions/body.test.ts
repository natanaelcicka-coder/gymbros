import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BODY_CONSENT_VERSION, BODY_SHAPE_NEUTRAL, gymToday, nextBodyCheckDate } from '@gymbros/core';

// Cifrado de mentira con la forma del real (v1:clave:nonce:cifrado:tag) y atado al propósito, como el AAD de AES-GCM.
// El real no se puede cargar acá: importa 'server-only'.
class CryptoConfigError extends Error {}
const encryptField = vi.fn(
  (plain: string, purpose: string) => `v1:t1:${purpose}:${Buffer.from(plain).toString('base64url')}:tag`,
);
const decryptField = vi.fn((value: string, purpose: string) => {
  const [, , usedFor, text] = value.split(':');
  if (usedFor !== purpose || !text) throw new Error('crypto: no abre');
  return Buffer.from(text, 'base64url').toString();
});

const rpc = vi.fn();
const getClaims = vi.fn();
const revalidatePath = vi.fn();
// Lo que devuelve cada tabla al leerla con la sesión del usuario.
let tables: Record<string, { data: unknown; error: unknown }> = {};
const order = vi.fn();
const limit = vi.fn();
const from = vi.fn((table: string) => {
  const result = Promise.resolve(tables[table]);
  const query = {
    select: () => query,
    order: (...args: unknown[]) => (order(...args), query),
    limit: (...args: unknown[]) => (limit(...args), result),
    maybeSingle: () => result,
  };
  return query;
});
vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({
  encryptField,
  decryptField,
  rethrowConfigError: (error: unknown) => {
    if (error instanceof CryptoConfigError) throw error;
  },
}));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc, from }), getClaims }));
vi.mock('@/server/body', () => import('../body'));

const actions = await import('./body');
const { getMyBody, readBodySex } = await import('../body');
const { GET } = await import('../../app/(athlete)/progreso/recordatorio.ics/route');

const MEASURES = { height: '175', weight: '78,5', neck: '38', chest: '100', arm: '33', waist: '88', back: '118' };
const PAYLOAD = { v: 1, height: 175, weight: 78.5, neck: 38, chest: 100, arm: 33, waist: 88, back: 118 };
// Los ocho campos de la forma como los manda el formulario, y lo que queda guardado.
const SHAPE_FIELDS = {
  shape_chest_muscle: '2',
  shape_chest_fat: '-1',
  shape_abdomen_muscle: '0',
  shape_abdomen_fat: '2',
  shape_arms_muscle: '1',
  shape_arms_fat: '-2',
  shape_legs_muscle: '-2',
  shape_legs_fat: '0',
};
const SHAPE = {
  chest: { muscle: 2, fat: -1 },
  abdomen: { muscle: 0, fat: 2 },
  arms: { muscle: 1, fat: -2 },
  legs: { muscle: -2, fat: 0 },
};
const form = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const consented = { sex: 'male', consent_version: BODY_CONSENT_VERSION, reminder_months: 1 };
const profile = (row: object | null) => (tables.body_profiles = { data: row, error: null });
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
// Como lo guarda la app: el dueño adelante y el JSON de las medidas, todo cifrado junto.
const encrypted = (payload: object, owner = ME) =>
  encryptField(`${owner}:${JSON.stringify(payload)}`, 'body_measurement');
// Lo que se cifró en la primera llamada, sin el dueño de adelante.
const savedPayload = () => JSON.parse(encryptField.mock.calls[0]![0].slice(ME.length + 1));

const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
  vi.spyOn(console, method).mockImplementation(() => {}),
);

beforeEach(() => {
  vi.clearAllMocks();
  tables = { body_profiles: { data: consented, error: null }, body_measurements: { data: [], error: null } };
  rpc.mockResolvedValue({ data: null, error: null });
  getClaims.mockResolvedValue({ sub: ME });
});

// Son datos de salud: ninguna acción ni lectura escribe en la consola, ni siquiera cuando falla.
afterEach(() => {
  for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
});

describe('guardar una medición', () => {
  it('Zod frena una medida fuera de rango antes de ir a la base y de cifrar', async () => {
    const save = (fields: Record<string, string>) => actions.saveBodyMeasurementAction({}, form(fields));
    expect((await save({ ...MEASURES, weight: '500' })).error).toMatch(/el peso/);
    expect((await save({ ...MEASURES, arm: '' })).error).toMatch(/el brazo/);
    expect((await save({ ...MEASURES, measuredOn: 'ayer' })).error).toMatch(/fecha/);
    // La RPC la rechazaría con un "Revisá los datos ingresados" que no dice cuál.
    expect((await save({ ...MEASURES, measuredOn: '2000-01-01' })).error).toBe(
      'Revisá la fecha: no puede ser de hace más de 10 años.',
    );
    expect(encryptField).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a la base va solo el cifrado, con el propósito body_measurement', async () => {
    // Hoy y no una fecha fija: el esquema rechaza las de hace más de 10 años.
    const fields = { ...MEASURES, note: ' Después de entrenar ', measuredOn: gymToday() };
    expect(await actions.saveBodyMeasurementAction({}, form(fields))).toEqual({ ok: true });

    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0] as [string, { p_payload_encrypted: string; p_measured_on?: string }];
    expect(name).toBe('log_my_body_measurement');
    expect(args.p_measured_on).toBe(fields.measuredOn);
    // Se cifra una sola vez, el JSON completo, y a la RPC va exactamente lo que devolvió el cifrado.
    expect(encryptField).toHaveBeenCalledTimes(1);
    const [plain, purpose] = encryptField.mock.calls[0]!;
    expect(purpose).toBe('body_measurement');
    // Adentro del cifrado va el dueño, que sale de la sesión, y después el JSON de las medidas.
    expect(plain.startsWith(`${ME}:`)).toBe(true);
    expect(savedPayload()).toEqual({ ...PAYLOAD, note: 'Después de entrenar' });
    expect(args.p_payload_encrypted).toBe(encryptField.mock.results[0]!.value);
    expect(JSON.stringify(args)).not.toMatch(/78|entrenar/);
    expect(revalidatePath).toHaveBeenCalledWith('/progreso');
  });

  it('la forma viaja adentro del mismo cifrado; los ajustes que no vienen valen 0', async () => {
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, ...SHAPE_FIELDS }))).toEqual({ ok: true });
    expect(savedPayload()).toEqual({ ...PAYLOAD, shape: SHAPE });
    // A la RPC no le llega nada nuevo: el cifrado y, si la hay, la fecha.
    expect(Object.keys(rpc.mock.calls[0]![1])).toEqual(['p_payload_encrypted', 'p_measured_on']);

    encryptField.mockClear();
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, shape_arms_muscle: ' 1 ' }))).toEqual({
      ok: true,
    });
    expect(savedPayload().shape).toEqual({ ...BODY_SHAPE_NEUTRAL, arms: { muscle: 1, fat: 0 } });
  });

  it('"Más partes" viaja en el mismo cifrado, al final de la forma; las partes que no vienen valen 0', async () => {
    profile({ ...consented, sex: 'female' });
    const fields = { shape_glutes: '2', shape_hips: '-1', shape_calves: ' 1 ', shape_bust: '-2' };
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, ...SHAPE_FIELDS, ...fields }))).toEqual({
      ok: true,
    });
    expect(savedPayload()).toEqual({
      ...PAYLOAD,
      shape: { ...SHAPE, extras: { glutes: 2, hips: -1, calves: 1, bust: -2 } },
    });

    // Solo una parte: las zonas en 0 y las demás partes también.
    encryptField.mockClear();
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, shape_calves: '2' }))).toEqual({ ok: true });
    expect(savedPayload().shape).toEqual({ ...BODY_SHAPE_NEUTRAL, extras: { glutes: 0, hips: 0, calves: 2, bust: 0 } });
  });

  it('el busto se guarda si la figura cifrada es femenina', async () => {
    profile({ ...consented, sex: null, sex_encrypted: encryptField(`${ME}:female`, 'body_sex') });
    encryptField.mockClear();
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, shape_bust: '2' }))).toEqual({ ok: true });
    expect(savedPayload().shape.extras).toEqual({ glutes: 0, hips: 0, calves: 0, bust: 2 });
  });

  it('en la figura masculina el busto se guarda en 0 aunque llegue en el formulario', async () => {
    const fields = { shape_glutes: '1', shape_bust: '2' };
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, ...fields }))).toEqual({ ok: true });
    expect(savedPayload().shape.extras).toEqual({ glutes: 1, hips: 0, calves: 0, bust: 0 });

    // Si el busto era lo único, no queda nada que guardar de la forma.
    encryptField.mockClear();
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, shape_bust: '-2' }))).toEqual({ ok: true });
    expect(savedPayload()).toEqual(PAYLOAD);
  });

  it.each([
    ['shape_glutes', 'Revisá el tamaño de los glúteos'],
    ['shape_hips', 'Revisá el ancho de la cadera'],
    ['shape_calves', 'Revisá el tamaño de las pantorrillas'],
    ['shape_bust', 'Revisá el tamaño del busto'],
  ])('rechaza "%s" fuera de -2..2 en español, sin cifrar ni guardar', async (name, message) => {
    for (const level of ['3', '-3', '1.5', 'mucho']) {
      expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, [name]: level }))).toEqual({
        error: `${message}: elegí entre "Mucho menos" y "Mucho más".`,
      });
    }
    expect(encryptField).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('con todos los ajustes en 0, o sin mandarlos, no guarda la forma', async () => {
    const zeros = Object.fromEntries(
      [...Object.keys(SHAPE_FIELDS), 'shape_glutes', 'shape_hips', 'shape_calves', 'shape_bust'].map((name) => [
        name,
        '0',
      ]),
    );
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, ...zeros }))).toEqual({ ok: true });
    expect(savedPayload()).toEqual(PAYLOAD);

    encryptField.mockClear();
    expect(await actions.saveBodyMeasurementAction({}, form(MEASURES))).toEqual({ ok: true });
    expect(savedPayload()).toEqual(PAYLOAD);
  });

  it.each(['-3', '3', '1.5', '1,5', '0x1', '1e0', 'mucho', '--1', '99'])(
    'rechaza un ajuste de forma de "%s" en español, sin cifrar ni guardar',
    async (level) => {
      const save = (name: string) => actions.saveBodyMeasurementAction({}, form({ ...MEASURES, [name]: level }));
      expect(await save('shape_arms_muscle')).toEqual({
        error: 'Revisá el músculo de brazos: elegí entre "Mucho menos" y "Mucho más".',
      });
      expect(await save('shape_abdomen_fat')).toEqual({
        error: 'Revisá la grasa de abdomen: elegí entre "Mucho menos" y "Mucho más".',
      });
      expect(encryptField).not.toHaveBeenCalled();
      expect(from).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it('sin sesión no cifra ni guarda', async () => {
    getClaims.mockResolvedValue(null);
    expect((await actions.saveBodyMeasurementAction({}, form(MEASURES))).error).toMatch(/sesión venció/);
    expect(encryptField).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('solo acepta números escritos con dígitos y guarda un decimal', async () => {
    for (const weight of ['0x64', '1e2', '0b1100100', '-80', '78.5.1', 'ochenta']) {
      expect((await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, weight }))).error).toMatch(/el peso/);
    }
    expect(rpc).not.toHaveBeenCalled();

    // La tolerancia de punto flotante deja pasar este valor: en el cifrado queda 78.5.
    const fields = { ...MEASURES, weight: '78.5000000001' };
    expect(await actions.saveBodyMeasurementAction({}, form(fields))).toEqual({ ok: true });
    expect(savedPayload().weight).toBe(78.5);
  });

  it('una nota de 280 con saltos de línea entra: el navegador los manda como CRLF', async () => {
    const crlf = String.fromCharCode(13, 10);
    const note = 'a'.repeat(139) + crlf + 'b'.repeat(140);
    expect(await actions.saveBodyMeasurementAction({}, form({ ...MEASURES, note }))).toEqual({ ok: true });
    expect(savedPayload().note).toBe(note.replace(crlf, String.fromCharCode(10)));
    expect(savedPayload().note).toHaveLength(280);
  });

  it('sin fecha no manda p_measured_on: la pone la base', async () => {
    await actions.saveBodyMeasurementAction({}, form(MEASURES));
    expect(rpc.mock.calls[0]![1].p_measured_on).toBeUndefined();
  });

  it.each([null, { ...consented, consent_version: null }, { ...consented, consent_version: BODY_CONSENT_VERSION + 1 }])(
    'sin el consentimiento de la versión vigente no guarda (%j)',
    async (row) => {
      profile(row);
      expect((await actions.saveBodyMeasurementAction({}, form(MEASURES))).error).toMatch(/aceptar cómo se usan/);
      expect(encryptField).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it('traduce el error de la RPC y no muestra el de Postgres', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'RATE_LIMITED' } });
    expect(await actions.saveBodyMeasurementAction({}, form(MEASURES))).toEqual({
      error: 'Demasiados intentos. Esperá un momento y probá de nuevo.',
    });
    rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key value' } });
    expect((await actions.saveBodyMeasurementAction({}, form(MEASURES))).error).not.toMatch(/duplicate/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('figura, consentimiento, recordatorio y borrado', () => {
  it('la figura: solo female o male, y a la base va cifrada con su dueña adelante', async () => {
    expect((await actions.setBodySexAction({}, form({ sex: 'otro' }))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
    expect(await actions.setBodySexAction({}, form({ sex: 'female' }))).toEqual({ ok: true });
    expect(encryptField).toHaveBeenCalledWith(`${ME}:female`, 'body_sex');
    expect(rpc).toHaveBeenCalledWith('set_my_body_sex', { p_sex_encrypted: encryptField.mock.results[0]!.value });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('female');
  });

  it('sin sesión no cifra ni llama a la base', async () => {
    getClaims.mockResolvedValue(null);
    expect((await actions.setBodySexAction({}, form({ sex: 'female' }))).error).toBe(
      'Tu sesión venció. Volvé a ingresar.',
    );
    expect(encryptField).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('la figura ya elegida no se cambia: lo dice en vez del genérico "Ya existe."', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    profile({ sex: null, sex_encrypted: encryptField(`${ME}:female`, 'body_sex') });
    expect(await actions.setBodySexAction({}, form({ sex: 'male' }))).toEqual({
      error: 'Tu figura ya quedó elegida y no se puede cambiar.',
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    // La misma otra vez (reintentar el alta) no es error: la base no compara cifrados, se compara acá.
    expect(await actions.setBodySexAction({}, form({ sex: 'female' }))).toEqual({ ok: true });
    // Igual con una fila de antes del cifrado, que tiene el sexo en claro.
    profile({ sex: 'male', sex_encrypted: null });
    expect(await actions.setBodySexAction({}, form({ sex: 'male' }))).toEqual({ ok: true });
    expect((await actions.setBodySexAction({}, form({ sex: 'female' }))).error).toBe(
      'Tu figura ya quedó elegida y no se puede cambiar.',
    );
    // El cifrado de otra persona copiado en esta fila no cuenta como la misma figura.
    profile({ sex: null, sex_encrypted: encryptField(`${OTHER}:female`, 'body_sex') });
    expect((await actions.setBodySexAction({}, form({ sex: 'female' }))).error).toBe(
      'Tu figura ya quedó elegida y no se puede cambiar.',
    );
    // Los demás errores siguen con su traducción de siempre.
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'UNAUTHENTICATED' } });
    expect((await actions.setBodySexAction({}, form({ sex: 'male' }))).error).toBe(
      'Tu sesión venció. Volvé a ingresar.',
    );
  });

  it('el consentimiento manda la versión vigente, no la que diga el formulario', async () => {
    expect(await actions.giveBodyConsentAction({}, form({ version: '99' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('give_my_body_consent', { p_version: BODY_CONSENT_VERSION });

    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'NOT_FOUND' } });
    expect((await actions.giveBodyConsentAction({}, form())).error).toBe('No encontramos lo que buscás.');
  });

  it('retirar el consentimiento llama a la RPC que borra todo', async () => {
    expect(await actions.withdrawBodyConsentAction({}, form())).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('withdraw_my_body_consent');
    expect(revalidatePath).toHaveBeenCalledWith('/progreso');
  });

  it('el recordatorio: cada 1 o cada 2 meses', async () => {
    for (const months of ['3', '0', '', '1.5']) {
      expect((await actions.setBodyReminderAction({}, form({ months }))).error).toBeTruthy();
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(await actions.setBodyReminderAction({}, form({ months: '2' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_my_body_reminder', { p_months: 2 });
  });

  it('borrar pide un uuid', async () => {
    expect((await actions.deleteBodyMeasurementAction({}, form({ id: '1 or 1=1' }))).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
    const id = crypto.randomUUID();
    expect(await actions.deleteBodyMeasurementAction({}, form({ id }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('delete_my_body_measurement', { p_id: id });
  });
});

describe('readBodySex', () => {
  const sealed = (text: string, purpose = 'body_sex') => encryptField(text, purpose);

  it('descifra la suya; prefiere el cifrado y tolera la columna en claro mientras dure el backfill', () => {
    expect(readBodySex({ sex: null, sex_encrypted: sealed(`${ME}:male`) }, ME)).toBe('male');
    expect(readBodySex({ sex: 'female', sex_encrypted: null }, ME)).toBe('female');
    expect(readBodySex({ sex: 'female', sex_encrypted: sealed(`${ME}:male`) }, ME)).toBe('male');
    expect(readBodySex(null, ME)).toBeNull();
  });

  it('un cifrado ajeno, roto, de otro propósito o sin sesión no da figura', () => {
    expect(readBodySex({ sex: null, sex_encrypted: sealed(`${OTHER}:male`) }, ME)).toBeNull();
    expect(readBodySex({ sex: null, sex_encrypted: sealed(`${ME}:otro`) }, ME)).toBeNull();
    expect(readBodySex({ sex: null, sex_encrypted: sealed(`${ME}:male`, 'phone') }, ME)).toBeNull();
    expect(readBodySex({ sex: null, sex_encrypted: 'v1:t1:no:es:valido' }, ME)).toBeNull();
    // Con un cifrado presente, la columna en claro no se usa de respaldo.
    expect(readBodySex({ sex: 'male', sex_encrypted: sealed(`${OTHER}:male`) }, ME)).toBeNull();
    expect(readBodySex({ sex: null, sex_encrypted: sealed(`${ME}:male`) }, undefined)).toBeNull();
  });

  it('sin claves no se disfraza de "sin figura": tira el error de configuración', () => {
    decryptField.mockImplementationOnce(() => {
      throw new CryptoConfigError('faltan claves');
    });
    expect(() => readBodySex({ sex: null, sex_encrypted: sealed(`${ME}:male`) }, ME)).toThrow(CryptoConfigError);
  });
});

describe('getMyBody', () => {
  it('la figura cifrada se devuelve descifrada', async () => {
    profile({ sex: null, sex_encrypted: encryptField(`${ME}:female`, 'body_sex'), consent_version: null });
    expect((await getMyBody()).sex).toBe('female');
  });

  it('una figura guardada que no se puede leer no cuenta como "sin elegir": la pantalla no ofrece elegirla', async () => {
    // Cifrado de otra persona, o uno que ninguna clave de FIELD_ENC_KEYS abre (se retiró antes de terminar la rotación).
    for (const sex_encrypted of [encryptField(`${OTHER}:female`, 'body_sex'), 'v1:t1:no:es:valido']) {
      profile({ sex: null, sex_encrypted, consent_version: BODY_CONSENT_VERSION });
      expect(await getMyBody()).toMatchObject({ sex: null, sexUnreadable: true });
    }
    // Legible, cifrada o en claro (filas de antes del 14/12/2026): no.
    profile({ sex: 'male', sex_encrypted: null });
    expect(await getMyBody()).toMatchObject({ sex: 'male', sexUnreadable: false });
  });

  it('sin perfil: sin figura, sin consentimiento y recordatorio cada 1 mes', async () => {
    profile(null);
    expect(await getMyBody()).toEqual({
      sex: null,
      sexUnreadable: false,
      consented: false,
      reminderMonths: 1,
      entries: [],
      unreadable: 0,
      broken: [],
    });
  });

  it('descifra fila por fila; una rota suma a unreadable y no rompe la pantalla', async () => {
    profile({ sex: 'female', consent_version: BODY_CONSENT_VERSION, reminder_months: 2 });
    tables.body_measurements = {
      error: null,
      // Como las pide getMyBody: de la más nueva a la más vieja.
      data: [
        { id: 'e', measured_on: '2026-11-01', payload_encrypted: encrypted(PAYLOAD) },
        // Una que descifra pero ya no valida, y una cifrada con otro propósito.
        { id: 'd', measured_on: '2026-10-20', payload_encrypted: encrypted({ ...PAYLOAD, weight: 9000 }) },
        {
          id: 'c',
          measured_on: '2026-10-15',
          payload_encrypted: encryptField(`${ME}:${JSON.stringify(PAYLOAD)}`, 'phone'),
        },
        { id: 'b', measured_on: '2026-10-01', payload_encrypted: 'v1:t1:no:es:valido' },
        { id: 'a', measured_on: '2026-09-01', payload_encrypted: encrypted({ ...PAYLOAD, note: 'Primera' }) },
      ],
    };
    const { v: _v, ...measures } = PAYLOAD;
    expect(await getMyBody()).toEqual({
      sex: 'female',
      sexUnreadable: false,
      consented: true,
      reminderMonths: 2,
      entries: [
        { id: 'a', measuredOn: '2026-09-01', measures, note: 'Primera', shape: BODY_SHAPE_NEUTRAL },
        { id: 'e', measuredOn: '2026-11-01', measures, note: null, shape: BODY_SHAPE_NEUTRAL },
      ],
      unreadable: 3,
      broken: [
        { id: 'd', measuredOn: '2026-10-20' },
        { id: 'c', measuredOn: '2026-10-15' },
        { id: 'b', measuredOn: '2026-10-01' },
      ],
    });
    // Las 1000 más nuevas: PostgREST corta ahí, y pidiéndolas de vieja a nueva se perdían las de hoy.
    expect(order).toHaveBeenCalledWith('measured_on', { ascending: false });
    expect(limit).toHaveBeenCalledWith(1000);
  });

  it('cada medición trae su forma; sin forma, o con una rota, es la neutra y se lee igual', async () => {
    tables.body_measurements = {
      error: null,
      data: [
        { id: 'c', measured_on: '2026-11-01', payload_encrypted: encrypted({ ...PAYLOAD, shape: SHAPE }) },
        {
          id: 'b',
          measured_on: '2026-10-01',
          payload_encrypted: encrypted({ ...PAYLOAD, note: 'Rota', shape: { ...SHAPE, arms: { muscle: 9, fat: 0 } } }),
        },
        { id: 'a', measured_on: '2026-09-01', payload_encrypted: encrypted(PAYLOAD) },
      ],
    };
    const body = await getMyBody();
    expect(body.entries.map((entry) => [entry.id, entry.note, entry.shape])).toEqual([
      ['a', null, BODY_SHAPE_NEUTRAL],
      ['b', 'Rota', BODY_SHAPE_NEUTRAL],
      ['c', null, SHAPE],
    ]);
    expect(body.unreadable).toBe(0);
  });

  it('"Más partes" se lee con la medición; sin el bloque, o con uno roto, las partes valen 0 y las zonas quedan', async () => {
    const extras = { glutes: 1, hips: 2, calves: -1, bust: 0 };
    tables.body_measurements = {
      error: null,
      data: [
        {
          id: 'b',
          measured_on: '2026-11-02',
          payload_encrypted: encrypted({ ...PAYLOAD, shape: { ...SHAPE, extras } }),
        },
        {
          id: 'a',
          measured_on: '2026-11-01',
          payload_encrypted: encrypted({ ...PAYLOAD, shape: { ...SHAPE, extras: { ...extras, glutes: 7 } } }),
        },
      ],
    };
    const body = await getMyBody();
    expect(body.entries.map((entry) => entry.shape)).toEqual([SHAPE, { ...SHAPE, extras }]);
    expect(body.unreadable).toBe(0);
  });

  it('lo que guarda la acción lo lee getMyBody, con su forma', async () => {
    const fields = { ...MEASURES, ...SHAPE_FIELDS, note: 'Hoy' };
    expect(await actions.saveBodyMeasurementAction({}, form(fields))).toEqual({ ok: true });
    const saved = rpc.mock.calls[0]![1].p_payload_encrypted as string;
    tables.body_measurements = {
      error: null,
      data: [{ id: 'a', measured_on: '2026-11-14', payload_encrypted: saved }],
    };
    const { v: _v, ...measures } = PAYLOAD;
    expect((await getMyBody()).entries).toEqual([
      { id: 'a', measuredOn: '2026-11-14', measures, note: 'Hoy', shape: SHAPE },
    ]);
  });

  it('el cifrado de otra persona, pegado en mi cuenta, no se muestra', async () => {
    tables.body_measurements = {
      error: null,
      data: [
        // Cifrados válidos (misma clave y propósito): de otra persona, con mi id pero no adelante, y sin dueño.
        {
          id: 'c',
          measured_on: '2026-11-03',
          payload_encrypted: encrypted({ ...PAYLOAD, note: 'SECRETO-DE-OTRA' }, OTHER),
        },
        { id: 'b', measured_on: '2026-11-02', payload_encrypted: encrypted({ ...PAYLOAD, note: `${ME}:` }, OTHER) },
        {
          id: 'a',
          measured_on: '2026-11-01',
          payload_encrypted: encryptField(JSON.stringify(PAYLOAD), 'body_measurement'),
        },
      ],
    };
    const body = await getMyBody();
    expect(body.entries).toEqual([]);
    expect(body.unreadable).toBe(3);
    expect(JSON.stringify(body)).not.toMatch(/SECRETO|78/);

    // Sin sesión tampoco se abre nada, aunque llegaran filas.
    getClaims.mockResolvedValue(null);
    tables.body_measurements = {
      error: null,
      data: [{ id: 'a', measured_on: '2026-11-01', payload_encrypted: encrypted(PAYLOAD) }],
    };
    expect((await getMyBody()).entries).toEqual([]);
  });

  it('un consentimiento de otra versión no cuenta', async () => {
    profile({ ...consented, consent_version: BODY_CONSENT_VERSION + 1 });
    expect((await getMyBody()).consented).toBe(false);
  });

  it('una lectura fallida hace throw con el código: no se confunde con "sin mediciones"', async () => {
    tables.body_measurements = { data: null, error: { code: '57014', message: 'timeout' } };
    await expect(getMyBody()).rejects.toThrow('getMyBody failed: 57014');
  });

  it('sin claves de cifrado propaga CryptoConfigError en vez de contar filas rotas', async () => {
    tables.body_measurements = {
      error: null,
      data: [{ id: 'a', measured_on: '2026-09-01', payload_encrypted: encrypted(PAYLOAD) }],
    };
    decryptField.mockImplementationOnce(() => {
      throw new CryptoConfigError('crypto: faltan claves');
    });
    await expect(getMyBody()).rejects.toBeInstanceOf(CryptoConfigError);
  });
});

describe('recordatorio.ics', () => {
  it('sin sesión responde 401 y no lee nada', async () => {
    getClaims.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it('arma el calendario desde la última medición, sin caché y sin datos personales', async () => {
    getClaims.mockResolvedValue({ sub: ME, email: 'ana@gym.ar' });
    profile({ ...consented, reminder_months: 2 });
    tables.body_measurements = {
      error: null,
      data: [{ id: 'a', measured_on: '2026-10-10', payload_encrypted: encrypted({ ...PAYLOAD, note: 'Privada' }) }],
    };
    const response = await GET();
    expect(response.headers.get('content-type')).toMatch(/^text\/calendar/);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="mis-medidas.ics"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const ics = await response.text();
    expect(ics).toContain('DTSTART;VALUE=DATE:20261210');
    expect(ics).toContain('RRULE:FREQ=MONTHLY;INTERVAL=2');
    expect(ics).not.toMatch(/78|Privada|ana@|11111111-/);
  });

  it('sin mediciones arranca en hoy + el intervalo', async () => {
    getClaims.mockResolvedValue({ sub: 'u-1' });
    // bodyReminderIcs agenda el 28 cuando el día es 29, 30 o 31.
    const next = nextBodyCheckDate(gymToday(), 1);
    const day = String(Math.min(Number(next.slice(8)), 28)).padStart(2, '0');
    expect(await (await GET()).text()).toContain(`DTSTART;VALUE=DATE:${next.slice(0, 4)}${next.slice(5, 7)}${day}`);
  });
});
