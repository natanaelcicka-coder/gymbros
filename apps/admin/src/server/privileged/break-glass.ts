import 'server-only';
import { decryptField } from '@gymbros/crypto';

/**
 * Único lugar de la Admin que descifra un teléfono (T50). La RPC ya validó que haya
 * un acceso de emergencia vigente de alcance "contact" y lo dejó auditado.
 */
export function revealPhone(encrypted: string): string {
  return decryptField(encrypted, 'phone');
}
