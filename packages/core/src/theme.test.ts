import { describe, expect, it } from 'vitest';
import { parseTheme, themeColorFor } from './theme';

describe('parseTheme', () => {
  it('sin cookie o con basura queda en claro (decisión del 13/11)', () => {
    expect(parseTheme(undefined)).toBe('light');
    expect(parseTheme('rosa')).toBe('light');
  });

  it('respeta lo que eligió la persona', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('system')).toBe('system');
  });
});

describe('themeColorFor', () => {
  it('fijo para claro y oscuro, por media query para automático', () => {
    expect(themeColorFor('light')).toBe('#f4f4f1');
    expect(themeColorFor('dark')).toBe('#0b0b0b');
    expect(themeColorFor('system')).toHaveLength(2);
  });
});
