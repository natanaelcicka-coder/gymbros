import { describe, expect, it } from 'vitest';
import { daysLeft } from './member-status';
import { medalTrack, VISIT_GOALS } from './medals';

describe('medalTrack', () => {
  it('sin ingresos: sin nivel y la primera meta a 1', () => {
    expect(medalTrack(VISIT_GOALS, 0)).toEqual({ level: null, next: { goal: 1, missing: 1, progress: 0 } });
  });
  it('el nivel es la meta alcanzada y el progreso cuenta desde ahí', () => {
    expect(medalTrack(VISIT_GOALS, 16)).toEqual({ level: 10, next: { goal: 25, missing: 9, progress: 6 / 15 } });
  });
  it('todas alcanzadas: nivel máximo y sin próxima', () => {
    expect(medalTrack(VISIT_GOALS, 900)).toEqual({ level: 500, next: null });
  });
});

describe('daysLeft', () => {
  it('días y fracción del período', () => {
    expect(daysLeft('2026-11-30', '2026-11-15', '2026-10-31')).toEqual({ days: 15, fraction: 0.5 });
  });
  it('vencida: días negativos y anillo vacío', () => {
    expect(daysLeft('2026-11-10', '2026-11-15', '2026-10-10')).toEqual({ days: -5, fraction: 0 });
  });
  it('sin vencimiento anterior toma un mes y no pasa de lleno', () => {
    expect(daysLeft('2026-12-15', '2026-11-15', null)).toEqual({ days: 30, fraction: 1 });
    expect(daysLeft('2027-01-15', '2026-11-15', null).fraction).toBe(1);
  });
});
