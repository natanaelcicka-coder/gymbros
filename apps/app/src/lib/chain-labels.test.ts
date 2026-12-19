import { describe, expect, it } from 'vitest';
import { formatDay, formatDayMonth } from './chain-labels';

describe('formatDayMonth', () => {
  it('lleva dos dígitos aunque el día y el mes tengan uno', () => {
    expect(formatDayMonth('2027-01-02T15:00:00Z')).toBe('02/01');
  });

  it('usa la hora de Argentina: las 01 UTC todavía son el día anterior', () => {
    expect(formatDayMonth('2027-01-03T01:00:00Z')).toBe('02/01');
    expect(formatDay('2027-01-03T01:00:00Z')).toBe('02/01/2027');
  });
});
