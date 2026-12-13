// Cuentas del gráfico de línea del historial de "Mi progreso" (SVG a mano: en la v1 no hay librería de gráficos).

/** Lienzo del SVG (viewBox) y márgenes: arriba entra el valor de cada punto y abajo las fechas. */
export const CHART = { width: 320, height: 180, left: 20, right: 20, top: 26, bottom: 30 };

// Separación mínima entre dos valores escritos: lo que ocupa "120,5" con letra de 10 px, más aire.
const LABEL_GAP = 34;

/** Un punto por medición: x según la fecha ("aaaa-mm-dd"), y según el valor (más alto, más arriba). */
export function chartPoints(series: { date: string; value: number }[]): { x: number; y: number }[] {
  const times = series.map((point) => Date.parse(point.date));
  const values = series.map((point) => point.value);
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const [v0, v1] = [Math.min(...values), Math.max(...values)];
  const width = CHART.width - CHART.left - CHART.right;
  const height = CHART.height - CHART.top - CHART.bottom;

  return series.map((point, index) => ({
    // Con un solo punto (o todos iguales) no hay rango: va al medio en vez de dividir por cero.
    x: CHART.left + (t1 === t0 ? width / 2 : (((times[index] ?? t0) - t0) / (t1 - t0)) * width),
    y: CHART.top + (v1 === v0 ? height / 2 : (1 - (point.value - v0) / (v1 - v0)) * height),
  }));
}

/**
 * A qué puntos se les escribe el valor sin que los textos se pisen: primero el inicial, el último, el máximo
 * y el mínimo; después el resto, mientras haya lugar. Con pocas mediciones salen todos; con 30, los que importan.
 */
export function labelledPoints(points: { x: number; y: number }[]): Set<number> {
  const byHeight = points.map((_, index) => index).sort((a, b) => (points[a]?.y ?? 0) - (points[b]?.y ?? 0));
  const order = [0, points.length - 1, byHeight[0] ?? 0, byHeight.at(-1) ?? 0, ...points.keys()];
  const chosen = new Set<number>();
  for (const index of order) {
    const x = points[index]?.x;
    if (x === undefined) continue;
    if ([...chosen].every((other) => Math.abs((points[other]?.x ?? 0) - x) >= LABEL_GAP)) chosen.add(index);
  }
  return chosen;
}
