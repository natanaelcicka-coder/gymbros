// Formato y normalización de dinero y fechas para toda la app.
// El dinero viaja como string y las cuentas las hace Postgres (AGENTS.md §3).

const MAX_INTEGER_DIGITS = 10; // numeric(12,2) = 10 enteros + 2 decimales

export class InvalidAmountError extends Error {
  constructor() {
    super('INVALID_AMOUNT');
    this.name = 'InvalidAmountError';
  }
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

/**
 * Convierte lo que escribió una persona a la forma que espera la RPC: "15000.50".
 * Acepta "15.000,50", "15000.50", "15,5" y "1.500". Rechaza "1,2,3", vacío y negativos.
 */
export function toAmountString(input: string): string {
  const raw = input.trim().replace(/\s/g, '');
  if (!raw || !/^[\d.,]+$/.test(raw)) throw new InvalidAmountError();

  const commas = count(raw, ',');
  const dots = count(raw, '.');

  let decimalSep: ',' | '.' | null = null;
  if (commas > 0 && dots > 0) {
    if (commas > 1 || dots > 1) throw new InvalidAmountError();
    decimalSep = raw.lastIndexOf(',') > raw.lastIndexOf('.') ? ',' : '.';
  } else if (commas > 0) {
    if (commas > 1) throw new InvalidAmountError();
    decimalSep = ',';
  } else if (dots === 1) {
    // "15.000" son mil pesos; "15000.50" son cincuenta centavos.
    decimalSep = raw.length - raw.lastIndexOf('.') - 1 <= 2 ? '.' : null;
  }
  // Con varios puntos, todos son separadores de miles: "1.234.567".

  const idx = decimalSep ? raw.lastIndexOf(decimalSep) : -1;
  const intRaw = idx >= 0 ? raw.slice(0, idx) : raw;
  const decRaw = idx >= 0 ? raw.slice(idx + 1) : '';

  const groupChar = intRaw.includes('.') ? '.' : intRaw.includes(',') ? ',' : null;
  let integer: string;
  if (groupChar === null) {
    if (!/^\d+$/.test(intRaw)) throw new InvalidAmountError();
    integer = intRaw;
  } else {
    // Un entero agrupado es 1.234 o 1.234.567; cualquier otra cosa está mal escrita.
    const grouped = new RegExp(`^\\d{1,3}(\\${groupChar}\\d{3})+$`);
    if (!grouped.test(intRaw)) throw new InvalidAmountError();
    integer = intRaw.split(groupChar).join('');
  }
  if (decRaw && !/^\d{1,2}$/.test(decRaw)) throw new InvalidAmountError();

  const significant = integer.replace(/^0+/, '');
  if (significant.length > MAX_INTEGER_DIGITS) throw new InvalidAmountError();

  return `${significant || '0'}.${decRaw.padEnd(2, '0')}`;
}

/**
 * Cantidades enteras que escribe una persona (límites de socios, staff, sucursales): "1000" o "1.000".
 * Una coma se rechaza en vez de adivinar: en Argentina "1,000" es uno con decimales.
 * Devuelve null si viene vacío (sin límite) y tira InvalidAmountError si no es un entero positivo.
 */
export function toPositiveInteger(input: string): number | null {
  const raw = input.trim().replace(/\s/g, '');
  if (!raw) return null;
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(raw)) throw new InvalidAmountError();
  const value = Number(raw.split('.').join(''));
  if (!Number.isSafeInteger(value) || value < 1) throw new InvalidAmountError();
  return value;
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
 * Antigüedad del socio a partir de dos fechas "AAAA-MM-DD" (las da la base, en la zona del gimnasio).
 * Un mes se cumple el mismo día del mes siguiente, o el último día si ese mes es más corto (31/1 → 28/2).
 */
export function memberTenure(since: string, today: string): { since: string; tenure: string } {
  const [sy, sm] = since.slice(0, 10).split('-').map(Number) as [number, number];
  const months = monthsSince(since, today);

  const sinceLabel = `${MONTHS[sm - 1]} ${sy}`;
  if (months <= 0) {
    return { since: sinceLabel, tenure: since.slice(0, 10) === today.slice(0, 10) ? 'Desde hoy' : 'Menos de un mes' };
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [
    years > 0 ? `${years} ${years === 1 ? 'año' : 'años'}` : '',
    rest > 0 ? `${rest} ${rest === 1 ? 'mes' : 'meses'}` : '',
  ].filter(Boolean);
  return { since: sinceLabel, tenure: parts.join(' y ') };
}

/** Meses cumplidos entre dos fechas "AAAA-MM-DD", con la misma regla de fin de mes que memberTenure. */
export function monthsSince(since: string, today: string): number {
  const [sy, sm, sd] = since.slice(0, 10).split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.slice(0, 10).split('-').map(Number) as [number, number, number];
  const lastDayOfMonth = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const months = (ty - sy) * 12 + (tm - sm);
  return td < sd && td !== lastDayOfMonth ? months - 1 : months;
}

/** 184 → "#0184": cuatro cifras como mínimo, para que se lea como número de carnet. */
export function formatMemberNumber(value: number): string {
  return `#${String(value).padStart(4, '0')}`;
}

/** "15000.5" → "$ 15.000,50" */
export function formatMoney(amount: string | number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
  }).format(Number(amount));
}

/** La fecha de hoy ("2026-11-06") en la zona del gimnasio; en UTC después de las 21 ya sería mañana. */
export function gymToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(now);
}

/** ("2026-05-31", 3) → "2026-02-28": n meses antes, con el día recortado al fin de mes, igual que `date - interval` en Postgres. */
export function monthsBefore(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month - 1 - months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** "2026-11-06" o Date → "06/11/2026". Las fechas de negocio se leen en UTC. */
export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(`${value.slice(0, 10)}T12:00:00Z`) : value;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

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

/** Estado de una cuota en palabras (la base guarda open/partial/paid/void). */
export function invoiceStatusLabel(status: string): string {
  return status === 'paid'
    ? 'pagada'
    : status === 'partial'
      ? 'pago parcial'
      : status === 'void'
        ? 'anulada'
        : 'abierta';
}
