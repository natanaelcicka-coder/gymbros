import { formatDate, formatMoney } from '@gymbros/core';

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

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/**
 * Título de una cuota en Mis cuotas: su mes. Con un plan semanal o diario varias caen en el mismo mes
 * (`periods` son los period_start de las cuotas del gimnasio) y se titulan con el día en que empieza cada una.
 */
export function invoiceTitle(periodStart: string, periods: string[]): string {
  const month = periodStart.slice(0, 7);
  return periods.filter((other) => other.startsWith(month)).length > 1
    ? `Cuota del ${formatDate(periodStart)}`
    : `Cuota de ${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
}
