// =============================================================================
// @gymbros/crypto — cifrado por campo, índice ciego y normalización de contactos
// SOLO SERVIDOR. Ningún archivo que corra en el navegador puede importar esto.
// (apps/*/src/server/** y route handlers / server actions únicamente)
//
// Variables de entorno (distintas por entorno, marcadas Sensitive en Vercel):
//   FIELD_ENC_KEYS       JSON {"<key_id>":"<base64 de 32 bytes>", ...}  (claves viejas incluidas, para descifrar)
//   FIELD_ENC_ACTIVE_KEY key_id con el que se cifra todo lo nuevo
//   BLIND_INDEX_KEY      base64 de 32 bytes (distinta de las de cifrado)
// Generar una clave:  node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
// =============================================================================
// Blinda el paquete: si un Client Component lo importa, el build falla (AGENTS.md §2.5).
import 'server-only';

import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parsePhoneNumberWithError } from 'libphonenumber-js/max';

// staff_text: textos libres del staff (nota de un pago, motivos de baja, anulación, archivo y acceso, nota de un código).
export type Purpose = 'phone' | 'email' | 'medical_file' | 'support_note' | 'staff_text';

const KEY_ID_RE = /^[a-z0-9]{1,16}$/;
const FILE_MAGIC = Buffer.from('GBF1');

/** Claves mal cargadas en el entorno: es un problema nuestro, no un dato inválido del usuario. */
export class CryptoConfigError extends Error {}

/** Para los catch que traducen un contacto inválido: una falla de configuración no se disfraza de "Revisá el número". */
export function rethrowConfigError(error: unknown): void {
  if (error instanceof CryptoConfigError) throw error;
}

type KeyRing = { active: string; keys: Map<string, Buffer>; index: Buffer };
let ring: KeyRing | null = null;

function loadRing(env: NodeJS.ProcessEnv = process.env): KeyRing {
  if (ring) return ring;
  const raw = env.FIELD_ENC_KEYS;
  const active = env.FIELD_ENC_ACTIVE_KEY;
  const index = env.BLIND_INDEX_KEY;
  if (!raw || !active || !index)
    throw new CryptoConfigError('crypto: faltan FIELD_ENC_KEYS, FIELD_ENC_ACTIVE_KEY o BLIND_INDEX_KEY');

  let parsed: Record<string, string>;
  try {
    parsed = JSON.parse(raw) as Record<string, string>;
  } catch {
    // El mensaje de JSON.parse cita el texto: con un error de tipeo, terminaría un pedazo de clave en los logs.
    throw new CryptoConfigError('crypto: FIELD_ENC_KEYS no es un JSON válido');
  }
  const keys = new Map<string, Buffer>();
  for (const [id, b64] of Object.entries(parsed)) {
    const key = Buffer.from(b64, 'base64');
    if (!KEY_ID_RE.test(id) || key.length !== 32) throw new CryptoConfigError(`crypto: clave inválida "${id}"`);
    keys.set(id, key);
  }
  if (!keys.has(active)) throw new CryptoConfigError('crypto: FIELD_ENC_ACTIVE_KEY no está en FIELD_ENC_KEYS');
  const indexKey = Buffer.from(index, 'base64');
  if (indexKey.length !== 32) throw new CryptoConfigError('crypto: BLIND_INDEX_KEY debe tener 32 bytes');
  for (const k of keys.values()) {
    if (k.length === indexKey.length && timingSafeEqual(k, indexKey))
      throw new CryptoConfigError('crypto: BLIND_INDEX_KEY no puede ser igual a una clave de cifrado');
  }
  ring = { active, keys, index: indexKey };
  return ring;
}

/** Valida las llaves antes de tomar trabajo que las necesita. Tira CryptoConfigError (sin valores). */
export function assertKeyRing(): void {
  loadRing();
}

/** Solo para tests: fuerza a releer las variables de entorno. */
export function _resetKeyRing(): void {
  ring = null;
}

const aad = (purpose: Purpose) => Buffer.from(`gymbros:${purpose}`, 'utf8');
const b64u = (b: Buffer) => b.toString('base64url');
const fromB64u = (s: string) => Buffer.from(s, 'base64url');

/** Cifra un texto. Devuelve  v1:<key_id>:<nonce>:<ciphertext>:<tag>  (base64url). */
export function encryptField(plaintext: string, purpose: Purpose): string {
  const { active, keys } = loadRing();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.get(active)!, nonce);
  cipher.setAAD(aad(purpose));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', active, b64u(nonce), b64u(ct), b64u(cipher.getAuthTag())].join(':');
}

/** Descifra. Lanza si el valor fue alterado, si el propósito no coincide o si falta la clave. */
export function decryptField(value: string, purpose: Purpose): string {
  const parts = value.split(':');
  if (parts.length !== 5 || parts[0] !== 'v1') throw new Error('crypto: formato inválido');
  const [, keyId, nonce, ct, tag] = parts as [string, string, string, string, string];
  const key = loadRing().keys.get(keyId);
  if (!key) throw new Error(`crypto: clave desconocida "${keyId}"`);
  // authTagLength: sin él, GCM acepta etiquetas recortadas (4 bytes) y es más fácil falsificar un valor.
  const decipher = createDecipheriv('aes-256-gcm', key, fromB64u(nonce), { authTagLength: 16 });
  decipher.setAAD(aad(purpose));
  decipher.setAuthTag(fromB64u(tag));
  return Buffer.concat([decipher.update(fromB64u(ct)), decipher.final()]).toString('utf8');
}

// Mismo formato que exige private.is_staff_text en la base: nonce de 12 bytes y tag de 16, en base64url.
const ENVELOPE_RE = /^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]{22}$/;

/** ¿Tiene forma de valor cifrado por encryptField? (no prueba que descifre) */
export function isEncryptedField(value: string): boolean {
  return ENVELOPE_RE.test(value);
}

/** Texto libre del staff listo para la RPC: recortado y cifrado; vacío es null. */
export function encryptStaffText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? encryptField(text, 'staff_text') : null;
}

/**
 * Texto libre del staff para mostrar. Lo viejo puede seguir en claro hasta correr `pnpm encrypt-staff-text`:
 * lo que no tiene forma de cifrado se muestra tal cual.
 */
export function readStaffText(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (!isEncryptedField(value)) return value;
  try {
    return decryptField(value, 'staff_text');
  } catch (error) {
    rethrowConfigError(error);
    return '(no se pudo descifrar)';
  }
}

/** ¿Hay que recifrar este valor con la clave activa? (para el job de rotación) */
export function needsRotation(value: string): boolean {
  return value.split(':')[1] !== loadRing().active;
}

/** Índice ciego: HMAC-SHA256 en hex (64 caracteres) del valor YA normalizado. */
export function blindIndex(normalized: string): string {
  return createHmac('sha256', loadRing().index).update(normalized, 'utf8').digest('hex');
}

/** Cifra un archivo (apto físico). Formato binario: GBF1 | len(keyId) | keyId | nonce(12) | tag(16) | ciphertext */
export function encryptFile(data: Buffer, purpose: Purpose = 'medical_file'): Buffer {
  const { active, keys } = loadRing();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.get(active)!, nonce);
  cipher.setAAD(aad(purpose));
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  const id = Buffer.from(active, 'utf8');
  return Buffer.concat([FILE_MAGIC, Buffer.from([id.length]), id, nonce, cipher.getAuthTag(), ct]);
}

export function decryptFile(blob: Buffer, purpose: Purpose = 'medical_file'): Buffer {
  if (blob.length < 4 + 1 + 1 + 12 + 16 || !blob.subarray(0, 4).equals(FILE_MAGIC))
    throw new Error('crypto: archivo inválido');
  const idLen = blob[4]!;
  const keyId = blob.subarray(5, 5 + idLen).toString('utf8');
  const key = loadRing().keys.get(keyId);
  if (!key) throw new Error(`crypto: clave desconocida "${keyId}"`);
  let p = 5 + idLen;
  const nonce = blob.subarray(p, (p += 12));
  const tag = blob.subarray(p, (p += 16));
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  decipher.setAAD(aad(purpose));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(p)), decipher.final()]);
}

// -----------------------------------------------------------------------------
// Normalización de contactos
// -----------------------------------------------------------------------------

export type NormalizedPhone = { e164: string; indexKey: string; hint: string };

/**
 * Teléfono → E.164 (país por defecto Argentina).
 * indexKey: en Argentina el mismo celular puede escribirse con o sin el "9"
 * (+54 9 11... / +54 11...). Para detectar duplicados, el índice ciego se calcula
 * SIN el 9; el E.164 completo se guarda cifrado tal como lo validó la librería.
 */
export function normalizePhone(input: string, defaultCountry: 'AR' = 'AR'): NormalizedPhone {
  const phone = parsePhoneNumberWithError(input.trim(), defaultCountry);
  if (!phone.isValid()) throw new Error('INVALID_PHONE');
  const e164 = phone.number;
  const indexKey = e164.replace(/^\+549(\d{10})$/, '+54$1');
  return { e164, indexKey, hint: e164.slice(-4) };
}

export type NormalizedEmail = { email: string; hint: string };

/** Email: trim + minúsculas. NO se quitan puntos ni sufijos "+" (spec §22.2). */
export function normalizeEmail(input: string): NormalizedEmail {
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('INVALID_EMAIL');
  const [local, domain] = email.split('@') as [string, string];
  return { email, hint: `${local.slice(0, 1)}•••@${domain}`.slice(0, 80) };
}

/** Atajo: todo lo que la RPC necesita para guardar un teléfono. */
export function protectPhone(input: string) {
  const n = normalizePhone(input);
  return {
    encrypted: encryptField(n.e164, 'phone'),
    hmac: blindIndex(n.indexKey),
    hint: n.hint,
  };
}

/** Atajo: todo lo que la RPC necesita para guardar un email de ficha. */
export function protectEmail(input: string) {
  const n = normalizeEmail(input);
  return {
    encrypted: encryptField(n.email, 'email'),
    hmac: blindIndex(n.email),
    hint: n.hint,
  };
}
