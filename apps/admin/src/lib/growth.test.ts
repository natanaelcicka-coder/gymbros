import { describe, expect, it } from 'vitest';
import { niceMax } from '../components/trend-chart';
import { lastAndBefore, monthCounts, monthMoney, signed, weekCounts } from './growth';

const months = [
  { month: '2026-10-01', new_gyms: 2, total_gyms: 2, new_members: 0, billed: '1500.50', collected: '0.00' },
  { month: '2026-11-01', new_gyms: 1, total_gyms: 3, new_members: 1200, billed: '0.00', collected: '0.00' },
];

describe('series de crecimiento', () => {
  it('arma meses en español y marca el último como en curso', () => {
    const points = monthCounts(months, (m) => m.new_members);
    expect(points.map((p) => [p.label, p.full, p.value, p.display, p.current])).toEqual([
      ['oct', 'octubre de 2026', 0, '0', false],
      ['nov', 'noviembre de 2026', 1200, '1.200', true],
    ]);
  });

  it('la plata se muestra desde el texto de la base', () => {
    const [oct] = monthMoney(months, (m) => m.billed);
    expect(oct?.value).toBe(1500.5);
    expect(oct?.display).toMatch(/1\.500,50/);
  });

  it('las semanas conservan el "sin dato"', () => {
    const points = weekCounts(
      [
        { week: '2026-11-02', checkins: 4, active_members: null },
        { week: '2026-11-09', checkins: 0, active_members: 12 },
      ],
      (w) => w.active_members,
    );
    expect(points.map((p) => [p.label, p.full, p.value, p.display])).toEqual([
      ['02/11', 'Semana del 02/11/2026', null, 'Sin dato'],
      ['09/11', 'Semana del 09/11/2026', 12, '12'],
    ]);
  });

  it('compara el último dato con cuatro semanas antes', () => {
    expect(lastAndBefore([1, 2, 3, 4, 5, 6, null])).toEqual({ last: 6, before: 2 });
    expect(lastAndBefore([null, null, 5])).toEqual({ last: 5, before: null });
    expect(lastAndBefore([null, null])).toEqual({ last: null, before: null });
  });

  it('signo y tope del eje', () => {
    expect([signed(3), signed(-1200), signed(0)]).toEqual(['+3', '−1.200', 'Igual']);
    expect([niceMax(0), niceMax(3), niceMax(7), niceMax(12), niceMax(250), niceMax(1500.5)]).toEqual([
      1, 5, 10, 20, 500, 2000,
    ]);
  });
});
