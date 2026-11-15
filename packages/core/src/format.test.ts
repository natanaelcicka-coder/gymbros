import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateTime,
  formatMemberNumber,
  formatMoney,
  gymToday,
  memberTenure,
  monthsBefore,
  monthsSince,
  toAmountString,
  toPositiveInteger,
} from './format';

describe('formatMemberNumber', () => {
  it.each([
    [1, '#0001'],
    [184, '#0184'],
    [12345, '#12345'],
  ])('%s → %s', (input, expected) => {
    expect(formatMemberNumber(input)).toBe(expected);
  });
});

describe('memberTenure', () => {
  it.each([
    ['2024-03-15', '2025-11-15', 'marzo 2024', '1 año y 8 meses'],
    ['2024-03-15', '2025-11-14', 'marzo 2024', '1 año y 7 meses'],
    ['2025-11-10', '2025-11-10', 'noviembre 2025', 'Desde hoy'],
    ['2025-10-20', '2025-11-10', 'octubre 2025', 'Menos de un mes'],
    ['2025-01-31', '2025-02-28', 'enero 2025', '1 mes'],
    ['2024-02-29', '2025-02-28', 'febrero 2024', '1 año'],
    ['2023-11-10', '2025-11-10', 'noviembre 2023', '2 años'],
  ])('desde %s al %s', (since, today, label, tenure) => {
    expect(memberTenure(since, today)).toEqual({ since: label, tenure });
  });
});

describe('montos de la Admin (revisión externa, punto 8)', () => {
  it('"50.000" son cincuenta mil, no cincuenta', () => {
    expect(toAmountString('50.000')).toBe('50000.00');
    expect(toAmountString('100.000')).toBe('100000.00');
    expect(toAmountString('130000')).toBe('130000.00');
  });
});

describe('toPositiveInteger', () => {
  it.each([
    ['1000', 1000],
    ['1.000', 1000],
    [' 599 ', 599],
    ['10', 10],
  ])('%s → %s', (input, expected) => {
    expect(toPositiveInteger(input)).toBe(expected);
  });

  it('vacío es "sin límite"', () => {
    expect(toPositiveInteger('  ')).toBeNull();
  });

  // "1,000" daba NaN, que viaja como null en JSON: el plan quedaba ilimitado sin aviso.
  it.each(['1,000', '0', '-5', '1.5', '10.00', 'abc', '1.0000'])('rechaza %s', (input) => {
    expect(() => toPositiveInteger(input)).toThrow('INVALID_AMOUNT');
  });
});

describe('toAmountString', () => {
  it.each([
    ['15.000,50', '15000.50'],
    ['15000.50', '15000.50'],
    ['15,5', '15.50'],
    ['1.500', '1500.00'],
    ['1500', '1500.00'],
    ['0,99', '0.99'],
    [' 8.000 ', '8000.00'],
    ['1.234.567', '1234567.00'],
  ])('%s → %s', (input, expected) => {
    expect(toAmountString(input)).toBe(expected);
  });

  it.each(['', '   ', '1,2,3', '1.2.3', '-500', 'abc', '15,000,00', '12345678901'])('rechaza %s', (input) => {
    expect(() => toAmountString(input)).toThrow('INVALID_AMOUNT');
  });
});

describe('formatMoney', () => {
  it('usa el formato argentino', () => {
    expect(formatMoney('15000.5').replace(/\u00a0/g, ' ')).toBe('$ 15.000,50');
  });
});

describe('formatDate', () => {
  it('muestra dd/mm/aaaa y no se corre un día por la zona horaria', () => {
    expect(formatDate('2026-01-31')).toBe('31/01/2026');
    expect(formatDate(new Date('2026-11-06T18:00:00Z'))).toBe('06/11/2026');
  });
});

describe('formatDateTime', () => {
  it('muestra la hora de Buenos Aires aunque el servidor esté en UTC', () => {
    const text = formatDateTime('2026-11-12T00:30:00Z');
    expect(text).toContain('11/11/2026');
    expect(text).toContain('21:30');
  });
});

describe('gymToday', () => {
  it('a las 22 de Buenos Aires sigue siendo hoy (en UTC ya es mañana)', () => {
    expect(gymToday(new Date('2026-11-12T01:00:00Z'))).toBe('2026-11-11');
    expect(gymToday(new Date('2026-11-11T03:00:00Z'))).toBe('2026-11-11');
  });
});

describe('monthsBefore', () => {
  it('resta meses como Postgres: recorta al fin de mes y cruza el año', () => {
    expect(monthsBefore('2026-11-15', 3)).toBe('2026-08-15');
    expect(monthsBefore('2026-05-31', 3)).toBe('2026-02-28');
    expect(monthsBefore('2028-05-31', 3)).toBe('2028-02-29');
    expect(monthsBefore('2027-02-10', 3)).toBe('2026-11-10');
    expect(monthsBefore('2026-12-31', 1)).toBe('2026-11-30');
  });
});

describe('monthsSince', () => {
  it('cuenta meses cumplidos con la regla de fin de mes', () => {
    expect(monthsSince('2026-01-31', '2026-02-28')).toBe(1);
    expect(monthsSince('2026-01-15', '2026-02-14')).toBe(0);
    expect(monthsSince('2025-11-15', '2026-11-15')).toBe(12);
  });
});
