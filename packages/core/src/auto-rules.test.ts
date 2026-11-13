import { describe, expect, it } from 'vitest';
import { AUTO_RULE_DEFAULTS, autoRuleSchema } from './schemas/auto-rules';
import { preferencesSchema } from './schemas/profile';

const ok = {
  gymId: '11111111-1111-4111-8111-111111111111',
  rule: 'inactive',
  enabled: true,
  days: '14',
  message: AUTO_RULE_DEFAULTS.inactive.message,
};

describe('avisos automáticos', () => {
  it('acepta los textos por defecto de las dos reglas', () => {
    expect(autoRuleSchema.parse(ok)).toMatchObject({ days: 14 });
    expect(
      autoRuleSchema.safeParse({ ...ok, rule: 'welcome', days: '7', message: AUTO_RULE_DEFAULTS.welcome.message })
        .success,
    ).toBe(true);
  });

  it('recorta los espacios antes de medir', () => {
    expect(autoRuleSchema.parse({ ...ok, message: '   Te esperamos, {nombre}.   ' }).message).toBe(
      'Te esperamos, {nombre}.',
    );
    expect(autoRuleSchema.safeParse({ ...ok, message: '   Hola    ' }).success).toBe(false);
  });

  it.each([
    'Mirá la promo en http://x.com',
    'Mirá la promo en HTTPS://x.com',
    'Entrá a WWW.gimnasio.com.ar',
    'Hola {nombre}, renová tu cuota en pagos-gym.com.ar',
    'Mirá bit.ly/promo',
    'Escribinos a hola@gym.com',
    'Volvé y pagá $5000 menos',
    '<b>Hola</b> te esperamos',
    'a'.repeat(281),
  ])('rechaza "%s"', (message) => {
    expect(autoRuleSchema.safeParse({ ...ok, message }).success).toBe(false);
  });

  it.each([
    ['days', '2'],
    ['days', '91'],
    ['days', '7.5'],
    ['rule', 'birthday'],
    ['gymId', 'no-es-un-uuid'],
  ])('rechaza %s = %s', (field, value) => {
    expect(autoRuleSchema.safeParse({ ...ok, [field]: value }).success).toBe(false);
  });

  it('acepta 280 caracteres justos', () => {
    expect(autoRuleSchema.safeParse({ ...ok, message: 'a'.repeat(280) }).success).toBe(true);
  });
});

describe('preferencias de avisos', () => {
  it('pide los tres interruptores como booleanos', () => {
    expect(preferencesSchema.safeParse({ email: true, push: false, motivation: false }).success).toBe(true);
    expect(preferencesSchema.safeParse({ email: true, push: false }).success).toBe(false);
    expect(preferencesSchema.safeParse({ email: 'on', push: true, motivation: true }).success).toBe(false);
  });
});
