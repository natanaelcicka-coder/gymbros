import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, toAmountString, toPositiveInteger } from './format';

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
