import { describe, expect, it } from 'vitest';
import { toUserError } from './errors';

describe('toUserError', () => {
  it('traduce los códigos de private.fail y respeta el texto propio de la acción', () => {
    expect(toUserError({ code: 'P0001', message: 'MFA_REQUIRED' }, 'x')).toBe('Volvé a verificar el segundo factor.');
    expect(toUserError({ code: 'P0001', message: 'NOT_FOUND' }, 'x', { NOT_FOUND: 'No está.' })).toBe('No está.');
  });

  it('nunca devuelve el código crudo ni traduce errores que no son de private.fail', () => {
    expect(toUserError({ code: 'P0001', message: 'RARO' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: 'P0001', message: 'toString' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: '42501', message: 'FORBIDDEN' }, 'Genérico')).toBe('Genérico');
    expect(toUserError(null, 'Genérico')).toBe('Genérico');
  });
});
