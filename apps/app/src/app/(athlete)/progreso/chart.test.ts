import { describe, expect, it } from 'vitest';
import { CHART, chartPoints, labelledPoints } from './chart';

const day = (offset: number) => new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
const inside = ({ x, y }: { x: number; y: number }) =>
  x >= CHART.left && x <= CHART.width - CHART.right && y >= CHART.top && y <= CHART.height - CHART.bottom;

describe('chartPoints', () => {
  it('sin mediciones no dibuja nada', () => {
    expect(chartPoints([])).toEqual([]);
    expect(labelledPoints([])).toEqual(new Set());
  });

  it('con una sola medición el punto va al medio', () => {
    expect(chartPoints([{ date: '2026-11-14', value: 78.5 }])).toEqual([{ x: 160, y: 88 }]);
  });

  it('con todos los valores iguales la línea queda a media altura', () => {
    const points = chartPoints([
      { date: day(0), value: 80 },
      { date: day(30), value: 80 },
    ]);
    expect(points).toEqual([
      { x: CHART.left, y: 88 },
      { x: CHART.width - CHART.right, y: 88 },
    ]);
  });

  it('el valor más alto queda arriba y las fechas avanzan hacia la derecha', () => {
    const [first, last] = chartPoints([
      { date: day(0), value: 82 },
      { date: day(40), value: 78 },
    ]);
    expect(first).toEqual({ x: CHART.left, y: CHART.top });
    expect(last).toEqual({ x: CHART.width - CHART.right, y: CHART.height - CHART.bottom });
  });

  it('con 30 mediciones todos los puntos entran en el lienzo', () => {
    const points = chartPoints(Array.from({ length: 30 }, (_, i) => ({ date: day(i * 31), value: 90 - (i % 7) })));
    expect(points).toHaveLength(30);
    expect(points.every(inside)).toBe(true);
    expect(points.every((point, i) => i === 0 || point.x > (points[i - 1]?.x ?? 0))).toBe(true);
  });
});

describe('labelledPoints', () => {
  it('con pocas mediciones separadas escribe todos los valores', () => {
    const points = chartPoints(Array.from({ length: 6 }, (_, i) => ({ date: day(i * 30), value: 80 - i })));
    expect(labelledPoints(points)).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  });

  it('con 30 escribe el primero y el último, y ningún texto pisa a otro', () => {
    const points = chartPoints(Array.from({ length: 30 }, (_, i) => ({ date: day(i * 31), value: 90 - (i % 7) })));
    const chosen = [...labelledPoints(points)];
    expect(chosen).toContain(0);
    expect(chosen).toContain(29);
    expect(chosen.length).toBeLessThan(30);
    for (const a of chosen)
      for (const b of chosen)
        if (a !== b) expect(Math.abs((points[a]?.x ?? 0) - (points[b]?.x ?? 0))).toBeGreaterThanOrEqual(34);
  });
});
