import { describe, expect, it } from 'vitest';
import { toUserError } from './errors';

describe('toUserError', () => {
  it('traduce los códigos de private.fail y respeta el texto propio de la acción', () => {
    expect(toUserError({ code: 'P0001', message: 'MFA_REQUIRED' }, 'x')).toBe('Volvé a verificar el segundo factor.');
    expect(toUserError({ code: 'P0001', message: 'NOT_FOUND' }, 'x', { NOT_FOUND: 'No está.' })).toBe('No está.');
    expect(toUserError({ code: 'P0001', message: 'REAUTH_REQUIRED' }, 'x')).toContain('código de tu autenticador');
  });

  it('traduce los dos códigos de la cortesía', () => {
    expect(toUserError({ code: 'P0001', message: 'GYM_IN_TRIAL' }, 'x')).toBe(
      'Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.',
    );
    expect(toUserError({ code: 'P0001', message: 'GYM_IN_COURTESY' }, 'x')).toBe(
      'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
    );
  });

  it('pide el monto a mano si el plan cambió en el período', () => {
    expect(toUserError({ code: 'P0001', message: 'PLAN_CHANGED_IN_PERIOD' }, 'x')).toContain(
      'Escribí el monto a mano.',
    );
  });

  it('explica por qué no se anula una factura con pagos', () => {
    expect(toUserError({ code: 'P0001', message: 'INVOICE_HAS_PAYMENTS' }, 'x')).toBe(
      'Esa factura ya tiene pagos registrados y no se puede anular.',
    );
  });

  it('nunca devuelve el código crudo ni traduce errores que no son de private.fail', () => {
    expect(toUserError({ code: 'P0001', message: 'RARO' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: 'P0001', message: 'toString' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: '42501', message: 'FORBIDDEN' }, 'Genérico')).toBe('Genérico');
    expect(toUserError(null, 'Genérico')).toBe('Genérico');
  });
});
