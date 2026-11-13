import { describe, expect, it } from 'vitest';
import { cashAlertSettingsSchema } from './schemas/cash-alerts';

const ok = {
  gymId: '11111111-1111-4111-8111-111111111111',
  voidCount: '3',
  voidDays: '7',
  discountPercent: '30',
  lateDays: '7',
};

describe('umbrales de las alertas de caja', () => {
  it('acepta los valores por defecto (vienen del formulario como texto)', () => {
    expect(cashAlertSettingsSchema.parse(ok)).toMatchObject({ voidCount: 3, discountPercent: 30 });
  });

  it.each([
    ['voidCount', '1'],
    ['voidCount', '51'],
    ['voidDays', '0'],
    ['voidDays', '61'],
    ['discountPercent', '0'],
    ['discountPercent', '100'],
    ['lateDays', '0'],
    ['lateDays', '366'],
    ['lateDays', '7.5'],
    ['voidCount', ''],
  ])('rechaza %s = %s', (field, value) => {
    expect(cashAlertSettingsSchema.safeParse({ ...ok, [field]: value }).success).toBe(false);
  });
});
