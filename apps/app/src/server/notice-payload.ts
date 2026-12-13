import 'server-only';
import { readStaffText } from '@gymbros/crypto';

/** El motivo de un acceso de soporte viaja cifrado (D13): se descifra acá, antes de mostrarlo o mandarlo por mail. */
export function revealNoticePayload<T extends { template: string; payload: unknown }>(row: T): T {
  if (row.template !== 'support_access.v1' || !row.payload || typeof row.payload !== 'object') return row;
  const payload = row.payload as Record<string, unknown>;
  return { ...row, payload: { ...payload, reason: readStaffText(payload.reason) } };
}
