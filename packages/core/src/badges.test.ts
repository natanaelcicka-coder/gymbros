import { describe, expect, it } from 'vitest';
import { BADGES, BADGE_NAME, badgeLevelLabel, badgeShort, isBadge } from './badges';
import { renderEmail } from './notifications';

describe('insignias', () => {
  it('cada insignia tiene nombre y texto de nivel', () => {
    for (const b of BADGES) {
      expect(BADGE_NAME[b]).toBeTruthy();
      expect(badgeLevelLabel(b, 1)).toBeTruthy();
    }
  });
  it('dice los niveles en palabras y corto', () => {
    expect(badgeLevelLabel('visits', 1)).toBe('1 entrenamiento');
    expect(badgeLevelLabel('tenure', 24)).toBe('2 años');
    expect(badgeLevelLabel('tenure', 6)).toBe('6 meses');
    expect(badgeShort('tenure', 12)).toBe('1 año');
    expect(badgeShort('streak', 4)).toBe('4 sem');
    expect(badgeShort('comeback', 2)).toBe('×2');
  });
  it('isBadge solo acepta las conocidas', () => {
    expect(isBadge('early')).toBe(true);
    expect(isBadge('toString')).toBe(false);
  });
  it('el email dice la insignia y no se rompe con datos raros', () => {
    const ok = renderEmail('badge_earned.v1', { badge: 'visits', level: 25, gym_name: 'Iron' });
    expect(ok.text).toContain('Entrenamientos: 25 entrenamientos');
    expect(ok.subject).toBe('¡Ganaste una insignia nueva!');
    expect(renderEmail('badge_earned.v1', { badge: '<b>', level: 'x' }).html).not.toContain('<b>');
  });
});
