import { describe, expect, it } from 'vitest';
import { weekStreak, weeklyCounts } from './activity';

describe('actividad por semana', () => {
  // Sábado 14/11/2026: la semana actual arranca el lunes 09/11.
  const today = '2026-11-14';

  it('cuenta por semana en hora argentina, con la actual al final', () => {
    const weeks = weeklyCounts(
      [
        '2026-11-10T12:00:00Z', // martes de esta semana
        '2026-11-09T02:30:00Z', // domingo 08/11 a las 23:30 en Argentina: semana pasada
        '2026-11-03T15:00:00Z',
        '2026-08-01T15:00:00Z', // fuera de las 4 semanas
      ],
      today,
      4,
    );
    expect(weeks.map((w) => [w.label, w.count, w.current])).toEqual([
      ['19/10', 0, false],
      ['26/10', 0, false],
      ['02/11', 2, false],
      ['09/11', 1, true],
    ]);
  });

  it('la racha no se corta porque esta semana todavía no vino', () => {
    const weeks = weeklyCounts(['2026-11-03T15:00:00Z', '2026-10-27T15:00:00Z'], today, 4);
    expect(weekStreak(weeks)).toBe(2);
    expect(weekStreak(weeklyCounts([], today, 4))).toBe(0);
  });
});
