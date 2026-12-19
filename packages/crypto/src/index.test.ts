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
  encryptStaffText,
  isEncryptedField,
  needsRotation,
  normalizeEmail,
  normalizePhone,
  protectPhone,
  readStaffText,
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

  it('cada validación del anillo frena y no cita el valor de la clave', () => {
    const k16 = randomBytes(16).toString('base64');
    const idx31 = randomBytes(31).toString('base64');
    const cases: Array<[Record<string, string | undefined>, string]> = [
      [{ FIELD_ENC_KEYS: JSON.stringify({ k1: k16 }) }, k16],
      [{ FIELD_ENC_ACTIVE_KEY: 'k9' }, k1],
      [{ BLIND_INDEX_KEY: idx31 }, idx31],
      [{ BLIND_INDEX_KEY: k1 }, k1],
      [{ BLIND_INDEX_KEY: undefined }, k1],
    ];
    for (const [env, secret] of cases) {
      setEnv('k1', { k1 });
      for (const [name, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      _resetKeyRing();
      let error: unknown;
      try {
        encryptField('x', 'phone');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(CryptoConfigError);
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it('rechaza descifrar con otro propósito (no se puede mover un cifrado de columna)', () => {
    expect(() => decryptField(encryptField('x', 'phone'), 'email')).toThrow();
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

  it('textos del staff: se cifran recortados, vacío es null, y la lectura tolera lo viejo en claro', () => {
    const enc = encryptStaffText('  Se muda de barrio  ')!;
    expect(isEncryptedField(enc)).toBe(true);
    expect(enc.length).toBeLessThanOrEqual(64 + Math.ceil((300 * 16) / 3));
    expect(readStaffText(enc)).toBe('Se muda de barrio');
    expect(encryptStaffText('   ')).toBeNull();
    expect(encryptStaffText(undefined)).toBeNull();
    // Datos de antes del cifrado y marcas del sistema ("Pausa del plan") se muestran como están.
    expect(readStaffText('Pausa del plan')).toBe('Pausa del plan');
    expect(readStaffText('v1:texto con dos puntos')).toBe('v1:texto con dos puntos');
    expect(readStaffText(null)).toBeNull();
    expect(readStaffText(42)).toBeNull();
    // Un cifrado de otro propósito no se muestra: no se mueve un teléfono a un motivo.
    expect(readStaffText(encryptField('+5491112345678', 'phone'))).toBe('(no se pudo descifrar)');
  });

  it('el tope de la base alcanza para 300 caracteres de 4 bytes', () => {
    const enc = encryptStaffText('😀'.repeat(300))!;
    expect(isEncryptedField(enc)).toBe(true);
    expect(enc.length).toBeLessThanOrEqual(64 + Math.ceil((300 * 16) / 3));
  });
});
