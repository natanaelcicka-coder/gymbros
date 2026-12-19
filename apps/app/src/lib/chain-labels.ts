// Textos de cadenas que usan las páginas (servidor) y los formularios (cliente).

export const CHAIN_ROLE_LABEL: Record<string, string> = {
  holder: 'Titular',
  owner: 'Dueño de la cadena',
  supervisor: 'Supervisor',
};

export const SHARE_LEVELS = [
  {
    value: 'members',
    label: 'Números de socios',
    hint: 'Socios activos, altas y bajas, asistencia y cuántos socios deben. Sin plata.',
  },
  {
    value: 'members_money',
    label: 'Números de socios + cobros',
    hint: 'Lo anterior más cobrado, emitido, pendiente y vencido en pesos, y los cobros por medio de pago.',
  },
] as const;

export const SHARE_LEVEL_LABEL: Record<string, string> = Object.fromEntries(
  SHARE_LEVELS.map((l) => [l.value, l.label]),
);

export const NEVER_SHARED =
  'Nunca se comparten teléfonos, emails, apto físico ni la ficha de cada socio: solo números.';

const DAY = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Argentina/Buenos_Aires',
});

/** Un timestamptz como dd/mm/aaaa en la hora de Argentina (formatDate corta la fecha en UTC). */
export const formatDay = (timestamp: string) => DAY.format(new Date(timestamp));

// es-AR ignora '2-digit' cuando no hay año (da "2/1"): se corta el dd/mm de dd/mm/aaaa.
export const formatDayMonth = (timestamp: string) => formatDay(timestamp).slice(0, 5);

// Mismos nombres que saas_plans (seed.sql); un código nuevo se muestra tal cual.
export const PLAN_LABEL: Record<string, string> = { free: 'Free', estandar: 'Estándar', plus: 'Plus', max: 'Max' };
