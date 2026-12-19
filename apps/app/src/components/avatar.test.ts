import { describe, expect, it } from 'vitest';
import { initials } from './avatar';

describe('initials', () => {
  it('las dos primeras palabras, en mayúscula y sin contar espacios de más', () => {
    expect(initials('  martina   gómez lópez ')).toBe('MG');
    expect(initials('Iron')).toBe('I');
    expect(initials('   ')).toBe('');
  });

  it('no parte un emoji en dos', () => {
    expect(initials('💪 Gym')).toBe('💪G');
  });
});
