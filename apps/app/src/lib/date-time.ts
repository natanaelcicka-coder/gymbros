const dateTime = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

/** Un timestamptz → "11/11/2026, 21:30" en la hora del gimnasio; el servidor corre en UTC. */
export function formatDateTime(value: string | Date): string {
  return dateTime.format(new Date(value));
}
