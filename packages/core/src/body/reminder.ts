import type { BodyReminderMonths } from '../schemas/body';

// Recordatorio de volver a medirse. Se calcula al cargar la pantalla: no hay cron.

// Solo "aaaa-mm-dd" de un día que existe: un timestamp, un 30/02 o un texto cualquiera fallan en vez de colarse.
function parts(date: string): [number, number, number] {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const real =
    /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === date;
  // El mensaje no repite el valor recibido: puede terminar en un log.
  if (!real) throw new RangeError('Fecha inválida: se espera aaaa-mm-dd.');
  return [year, month, day];
}

/**
 * Fecha "aaaa-mm-dd" + meses de calendario. Si el mes de destino es más corto, cae en su último día
 * (31/01 + 1 mes = 28/02, o 29/02 en año bisiesto).
 */
export function nextBodyCheckDate(lastMeasuredOn: string, months: BodyReminderMonths): string {
  const [year, month, day] = parts(lastMeasuredOn);
  // `month` va de 1 a 12, así que el índice del mes de destino es month - 1 + months; el día 0 del siguiente es su último día.
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/**
 * ¿Ya toca medirse otra vez? Sin primera medición (null) todavía no hay nada que recordar.
 * `today` es la fecha de negocio "aaaa-mm-dd" en Buenos Aires (`gymToday()`), la misma zona fija que usa la RPC.
 * Un timestamp lanza RangeError: `new Date().toISOString()` es UTC y después de las 21 avisaría un día antes.
 */
export function isBodyCheckDue(lastMeasuredOn: string | null, months: BodyReminderMonths, today: string): boolean {
  if (lastMeasuredOn === null) return false;
  parts(today);
  return today >= nextBodyCheckDate(lastMeasuredOn, months);
}

const ICS_TITLE = 'Actualizar mis medidas en GymBrOS';

/**
 * Archivo .ics (RFC 5545) con un evento de día completo que se repite cada 1 o 2 meses desde `start`.
 * No lleva datos personales: ni nombre, ni medidas, ni gimnasio. `now` solo existe para fijar DTSTAMP en los tests.
 */
export function bodyReminderIcs({
  months,
  start,
  now = new Date(),
}: {
  months: BodyReminderMonths;
  start: string;
  now?: Date;
}): string {
  // `months` y `start` terminan dentro del archivo: se validan acá aunque quien llame se olvide del Zod.
  if (months !== 1 && months !== 2) throw new RangeError('Intervalo inválido: se espera 1 o 2.');
  const [year, month, day] = parts(start);
  // atajo: del 29 al 31 se agenda el 28, porque un RRULE mensual saltea los meses que no tienen ese día (RFC 5545 §3.3.10);
  // cambiarlo por BYMONTHDAY + BYSETPOS si algún día importan esos dos o tres días.
  const date = new Date(Date.UTC(year, month - 1, Math.min(day, 28))).toISOString().slice(0, 10).replaceAll('-', '');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GymBrOS//Mi progreso//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    // UID fijo, sin fecha ni intervalo: cada medición nueva corre la fecha, y al importar el archivo nuevo
    // el calendario reemplaza la serie anterior en vez de sumar otra que se repite para siempre.
    'UID:body-check@gymbros',
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    // Con el mismo UID y sin SEQUENCE mayor, el calendario se queda con lo que ya importó (la fecha vieja). Son los
    // minutos de la descarga y no la fecha de inicio: al pasar de "cada 2 meses" a "cada mes" la fecha retrocede.
    `SEQUENCE:${Math.floor(now.getTime() / 60_000)}`,
    `DTSTART;VALUE=DATE:${date}`,
    `RRULE:FREQ=MONTHLY;INTERVAL=${months}`,
    `SUMMARY:${ICS_TITLE}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${ICS_TITLE}`,
    // El evento es de día completo (empieza a las 00:00): avisa a las 9 de la mañana.
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
