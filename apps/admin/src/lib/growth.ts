import { formatMoney } from '@gymbros/core';
import type { TrendPoint } from '@/components/trend-chart';

/** Lo que devuelve admin_growth: 12 meses y 12 semanas, del más viejo al actual (el último, en curso). */
export type Growth = {
  months: {
    month: string;
    new_gyms: number;
    total_gyms: number;
    new_members: number;
    billed: string;
    collected: string;
  }[];
  weeks: { week: string; checkins: number; active_members: number | null }[];
};
export type GrowthMonth = Growth['months'][number];
export type GrowthWeek = Growth['weeks'][number];

// Las fechas llegan como "2026-11-01": en UTC, para que la zona del servidor no corra el día.
const monthShort = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' });
const monthLong = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const count = (n: number) => n.toLocaleString('es-AR');

function monthPoint(month: string, current: boolean, value: number | null, display: string): TrendPoint {
  const date = new Date(`${month}T00:00:00Z`);
  return { label: monthShort.format(date), full: monthLong.format(date), value, display, current };
}

function weekPoint(week: string, current: boolean, value: number | null, display: string): TrendPoint {
  const [y, m, d] = week.split('-');
  return { label: `${d}/${m}`, full: `Semana del ${d}/${m}/${y}`, value, display, current };
}

/** Una serie de conteos por mes. */
export const monthCounts = (months: GrowthMonth[], pick: (m: GrowthMonth) => number) =>
  months.map((m, i) => monthPoint(m.month, i === months.length - 1, pick(m), count(pick(m))));

/** Una serie de plata de GymBrOS por mes: se muestra el texto de la base; el número es solo para la altura. */
export const monthMoney = (months: GrowthMonth[], pick: (m: GrowthMonth) => string) =>
  months.map((m, i) => monthPoint(m.month, i === months.length - 1, Number(pick(m)), formatMoney(pick(m))));

/** Una serie de conteos por semana; null (sin dato) se mantiene. */
export const weekCounts = (weeks: GrowthWeek[], pick: (w: GrowthWeek) => number | null) =>
  weeks.map((w, i) => {
    const value = pick(w);
    return weekPoint(w.week, i === weeks.length - 1, value, value === null ? 'Sin dato' : count(value));
  });

/** El último valor con dato y el de cuatro posiciones antes (también con dato), para "cambio en 4 semanas". */
export function lastAndBefore(values: (number | null)[], back = 4) {
  const last = values.findLastIndex((v) => v !== null);
  if (last < 0) return { last: null, before: null };
  const prev = values[last - back];
  return { last: values[last] as number, before: prev ?? null };
}

/** "+3" / "−2" / "Igual", con el signo menos tipográfico. */
export function signed(n: number) {
  if (n === 0) return 'Igual';
  return n > 0 ? `+${count(n)}` : `−${count(-n)}`;
}

/** Marcas del eje para plata: compactas ("$ 60 mil"). */
export const moneyTick = (n: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n);
