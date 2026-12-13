import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CryptoConfigError,
  _resetKeyRing,
  blindIndex,
  decryptField,
  decryptFile,
  encryptField,
  encryptFile,
  needsRotation,
  normalizeEmail,
  normalizePhone,
  protectPhone,
  rethrowConfigError,
} from './index';

const k1 = randomBytes(32).toString('base64');
const k2 = randomBytes(32).toString('base64');
const idx = randomBytes(32).toString('base64');

function setEnv(active: string, keys: Record<string, string>) {
  process.env.FIELD_ENC_KEYS = JSON.stringify(keys);
  process.env.FIELD_ENC_ACTIVE_KEY = active;
  process.env.BLIND_INDEX_KEY = idx;
  _resetKeyRing();
}

describe('crypto', () => {
  beforeEach(() => setEnv('k1', { k1 }));

  it('cifra y descifra; cada cifrado es distinto (nonce aleatorio)', () => {
    const a = encryptField('+5491112345678', 'phone');
    const b = encryptField('+5491112345678', 'phone');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1:k1:')).toBe(true);
    expect(decryptField(a, 'phone')).toBe('+5491112345678');
  });

  it('rechaza un valor alterado', () => {
    const parts = encryptField('hola', 'phone').split(':');
    parts[3] = Buffer.from('chau').toString('base64url');
    expect(() => decryptField(parts.join(':'), 'phone')).toThrow();
  });

  it('rechaza una etiqueta recortada', () => {
    const parts = encryptField('hola', 'phone').split(':');
    parts[4] = Buffer.from(parts[4]!, 'base64url').subarray(0, 4).toString('base64url');
    expect(() => decryptField(parts.join(':'), 'phone')).toThrow();
  });

  it('un FIELD_ENC_KEYS mal escrito no cita la clave en el error', () => {
    process.env.FIELD_ENC_KEYS = `{"k1":"${k1}"`;
    _resetKeyRing();
    expect(() => encryptField('x', 'phone')).toThrow(/^crypto: FIELD_ENC_KEYS no es un JSON válido$/);
  });

  it('claves mal cargadas: se distinguen de un teléfono inválido', () => {
    process.env.FIELD_ENC_KEYS = '{"k1":"corta"}';
    _resetKeyRing();
    expect(() => protectPhone('11 2345-6789')).toThrow(CryptoConfigError);
    expect(() => rethrowConfigError(new Error('INVALID_PHONE'))).not.toThrow();
    setEnv('k1', { k1 });
    expect(() => protectPhone('123')).not.toThrow(CryptoConfigError);
    expect(() => protectPhone('123')).toThrow();
  });

  it('rechaza descifrar con otro propósito (no se puede mover un cifrado de columna)', () => {
    expect(() => decryptField(encryptField('x', 'phone'), 'email')).toThrow();
  });

  it('medidas corporales: el JSON vuelve igual, entra en lo que acepta la base y no se lee con otro propósito', () => {
    // '€' x 280 es la nota imprimible más pesada (3 bytes por carácter). Los caracteres de control no entran:
    // JSON los escribe como \uXXXX (6 bytes) y la misma nota pasa de 2000; los rechaza el esquema de core (NOTE_TEXT en schemas/body.ts).
    const plain = JSON.stringify({
      v: 1,
      height: 175,
      weight: 78.5,
      neck: 38,
      chest: 100,
      arm: 33,
      waist: 88,
      back: 118,
      note: '€'.repeat(280),
    });
    const enc = encryptField(plain, 'body_measurement');
    expect(JSON.parse(decryptField(enc, 'body_measurement'))).toEqual(JSON.parse(plain));
    // El mismo formato y tope que valida log_my_body_measurement.
    expect(enc).toMatch(/^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]*:[A-Za-z0-9_-]+$/);
    expect(enc.length).toBeLessThanOrEqual(2000);
    expect(enc).not.toContain('78.5');
    expect(() => decryptField(enc, 'support_note')).toThrow();
  });

  it('el sexo de Mi progreso entra en el formato y el tope de set_my_body_sex, y no abre como medición', () => {
    const plain = '11111111-1111-4111-8111-111111111111:female';
    const enc = encryptField(plain, 'body_sex');
    expect(decryptField(enc, 'body_sex')).toBe(plain);
    expect(enc).toMatch(/^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]*:[A-Za-z0-9_-]+$/);
    expect(enc.length).toBeLessThanOrEqual(200);
    expect(enc).not.toContain('female');
    expect(() => decryptField(enc, 'body_measurement')).toThrow();
  });

  it('rota: cifra con la activa y descifra con las viejas', () => {
    const old = encryptField('dato', 'email');
    setEnv('k2', { k1, k2 });
    expect(decryptField(old, 'email')).toBe('dato');
    expect(needsRotation(old)).toBe(true);
    expect(needsRotation(encryptField('dato', 'email'))).toBe(false);
  });

  it('índice ciego estable, 64 hex', () => {
    expect(blindIndex('a')).toBe(blindIndex('a'));
    expect(blindIndex('a')).toMatch(/^[0-9a-f]{64}$/);
    expect(blindIndex('a')).not.toBe(blindIndex('b'));
  });

  it('archivos', () => {
    const data = randomBytes(5000);
    expect(decryptFile(encryptFile(data)).equals(data)).toBe(true);
  });

  it('teléfono argentino: mismo índice con y sin 9 / con 15', () => {
    const a = normalizePhone('+54 9 11 2345-6789');
    const b = normalizePhone('11 15 2345-6789');
    const c = normalizePhone('+54 11 2345-6789');
    expect(a.e164).toBe('+5491123456789');
    expect(a.indexKey).toBe(c.indexKey);
    expect(b.indexKey).toBe(a.indexKey);
    expect(a.hint).toBe('6789');
    expect(() => normalizePhone('123')).toThrow();
  });

  it('email: minúsculas, sin tocar puntos ni +', () => {
    expect(normalizeEmail('  Juan.Perez+gym@Gmail.com ').email).toBe('juan.perez+gym@gmail.com');
    expect(() => normalizeEmail('no-es-email')).toThrow();
  });

  it('protectPhone devuelve lo que la base acepta', () => {
    const p = protectPhone('11 2345-6789');
    expect(p.encrypted).toMatch(/^v1:/);
    expect(p.hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(p.hint).toMatch(/^[0-9]{4}$/);
  });
});
