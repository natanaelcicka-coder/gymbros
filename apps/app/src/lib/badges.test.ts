import { describe, expect, it } from 'vitest';
import { parseBadges, parseEarned } from './badges';

describe('parseEarned', () => {
  it('se queda solo con las insignias conocidas y bien formadas', () => {
    expect(
      parseEarned([
        { id: 'a', badge: 'visits', level: 10 },
        { id: 'b', badge: 'toString', level: 1 },
        { id: 'c', badge: 'streak', level: 'x' },
        null,
      ]),
    ).toEqual([{ id: 'a', badge: 'visits', level: 10 }]);
    expect(parseEarned('nada')).toEqual([]);
  });
});

describe('parseBadges', () => {
  it('lee my_badges y tolera datos que faltan', () => {
    expect(
      parseBadges({
        badges: [
          { badge: 'visits', value: 16, level: 10, next: 25 },
          { badge: 'comeback', value: 0, level: null, next: 1 },
          { badge: 'otra', value: 1 },
        ],
        unseen: [{ id: 'u', badge: 'early', level: 5 }],
      }),
    ).toEqual({
      badges: [
        { badge: 'visits', value: 16, level: 10, next: 25 },
        { badge: 'comeback', value: 0, level: null, next: 1 },
      ],
      unseen: [{ id: 'u', badge: 'early', level: 5 }],
    });
    expect(parseBadges(null)).toEqual({ badges: [], unseen: [] });
  });
});
