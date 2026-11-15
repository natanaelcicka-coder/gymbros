// Períodos del panel de la cadena: fechas de negocio 'aaaa-mm-dd' (sin hora). Son fechas, no dinero.

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');

function monthBefore(date: string) {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/** Este mes (hasta hoy) y el mes anterior completo, en la fecha del gimnasio. */
export function monthPresets(today: string) {
  const prev = monthBefore(today);
  const prefix = `${prev.year}-${pad(prev.month)}`;
  return {
    thisMonth: { from: `${today.slice(0, 7)}-01`, to: today },
    previousMonth: { from: `${prefix}-01`, to: `${prefix}-${pad(lastDay(prev.year, prev.month))}` },
  };
}

/**
 * El período con el que se compara. Si arranca el día 1 y no cruza de mes, es el mismo tramo del mes anterior
 * (del 1 al 14 contra el 1 al 14; un mes entero contra el mes anterior entero). Si no, los mismos días justo antes.
 */
export function previousPeriod(from: string, to: string) {
  if (from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7)) {
    const [year, month, day] = to.split('-').map(Number) as [number, number, number];
    const prev = monthBefore(from);
    const prevLast = lastDay(prev.year, prev.month);
    const endDay = day === lastDay(year, month) ? prevLast : Math.min(day, prevLast);
    const prefix = `${prev.year}-${pad(prev.month)}`;
    return { from: `${prefix}-01`, to: `${prefix}-${pad(endDay)}` };
  }
  const days = (toTime(to) - toTime(from)) / DAY + 1;
  return { from: toDate(toTime(from) - days * DAY), to: toDate(toTime(from) - DAY) };
}

/** Lee ?desde=&hasta= de la URL; si falta o no es válido (o pasa de 366 días), este mes. invalid: pidió un rango y no sirve. */
export function chainPeriod(desde: string | undefined, hasta: string | undefined, today: string) {
  const { thisMonth, previousMonth } = monthPresets(today);
  // Ida y vuelta: Date.parse acepta "2026-02-30" y lo pasa al 2 de marzo.
  const real = (d: string | undefined): d is string =>
    !!d && ISO.test(d) && !Number.isNaN(toTime(d)) && toDate(toTime(d)) === d;
  const valid = real(desde) && real(hasta) && desde <= hasta && (toTime(hasta) - toTime(desde)) / DAY <= 366;
  const from = valid ? desde : thisMonth.from;
  const to = valid ? hasta : thisMonth.to;
  const preset =
    from === thisMonth.from && to === thisMonth.to
      ? 'this_month'
      : from === previousMonth.from && to === previousMonth.to
        ? 'previous_month'
        : 'range';
  const invalid = !valid && (desde !== undefined || hasta !== undefined);
  return { from, to, preset, invalid, previous: previousPeriod(from, to), thisMonth, previousMonth } as const;
}
