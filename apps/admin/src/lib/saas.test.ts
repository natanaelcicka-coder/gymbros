import { describe, expect, it } from 'vitest';
import { addDays, PROMO_CODE_RE, promoSummary, randomPromoCode } from './saas';

describe('promoSummary', () => {
  it('días gratis', () => {
    expect(promoSummary({ kind: 'free_days', plan_name: 'Max', free_days: 30 })).toBe('30 días gratis del plan Max');
    expect(promoSummary({ kind: 'free_days', plan_name: 'Max', free_days: 1 })).toBe('1 día gratis del plan Max');
  });
  it('descuento', () => {
    expect(promoSummary({ kind: 'percent_off', percent_off: 20, discount_months: 3 })).toBe(
      '20 % de descuento por 3 meses',
    );
    expect(promoSummary({ kind: 'percent_off', percent_off: 50, discount_months: 1 })).toBe(
      '50 % de descuento por 1 mes',
    );
  });
});

describe('randomPromoCode', () => {
  it('siempre cumple el formato de la base', () => {
    for (let i = 0; i < 200; i++) expect(randomPromoCode()).toMatch(PROMO_CODE_RE);
  });
});

describe('addDays', () => {
  it('cruza meses y años', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
  });
});
