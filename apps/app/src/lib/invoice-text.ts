import { formatMoney } from '@gymbros/core';

/**
 * Renglón que le explica al socio por qué su cuota no vale lo del plan; null si no tiene ajustes.
 * El signo se lee del texto: la suma la hizo Postgres y acá no se hacen cuentas de plata. Nunca lleva el motivo que escribió el dueño.
 */
export function adjustmentNote(adjustments: string | number | null | undefined): string | null {
  const total = String(adjustments ?? 0);
  if (Number(total) === 0) return null;
  return total.startsWith('-')
    ? `Con descuento de ${formatMoney(total.slice(1))}`
    : `Incluye recargo de ${formatMoney(total)}`;
}
