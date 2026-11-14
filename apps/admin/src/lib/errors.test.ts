import { describe, expect, it } from 'vitest';
import { toAuthError, toUserError } from './errors';

describe('toUserError', () => {
  it('traduce los códigos de private.fail y respeta el texto propio de la acción', () => {
    expect(toUserError({ code: 'P0001', message: 'MFA_REQUIRED' }, 'x')).toBe('Volvé a verificar el segundo factor.');
    expect(toUserError({ code: 'P0001', message: 'NOT_FOUND' }, 'x', { NOT_FOUND: 'No está.' })).toBe('No está.');
  });

  it('traduce los dos códigos de la cortesía', () => {
    expect(toUserError({ code: 'P0001', message: 'GYM_IN_TRIAL' }, 'x')).toBe(
      'Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.',
    );
    expect(toUserError({ code: 'P0001', message: 'GYM_IN_COURTESY' }, 'x')).toBe(
      'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
    );
  });

  it('nunca devuelve el código crudo ni traduce errores que no son de private.fail', () => {
    expect(toUserError({ code: 'P0001', message: 'RARO' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: 'P0001', message: 'toString' }, 'Genérico')).toBe('Genérico');
    expect(toUserError({ code: '42501', message: 'FORBIDDEN' }, 'Genérico')).toBe('Genérico');
    expect(toUserError(null, 'Genérico')).toBe('Genérico');
  });
});

describe('toAuthError', () => {
  it('traduce los códigos de Supabase Auth y nunca devuelve el mensaje crudo', () => {
    expect(toAuthError({ code: 'too_many_passkeys' }, 'Genérico')).toMatch(/máximo de llaves/);
    expect(toAuthError({ code: 'webauthn_credential_exists' }, 'Genérico')).toMatch(/ya tiene una llave/);
    expect(toAuthError({ code: 'same_password' }, 'Genérico')).toBe('Esa ya es tu contraseña. Elegí otra.');
    expect(toAuthError({ code: 'weak_password' }, 'Genérico')).toMatch(/fácil de adivinar/);
    expect(toAuthError({ code: 'reauthentication_needed' }, 'Genérico')).toMatch(/cerrá sesión, volvé a entrar/);
    expect(toAuthError({ code: 'over_request_rate_limit' }, 'Genérico')).toMatch(/Demasiados intentos/);
    expect(toAuthError({ code: 'raro' }, 'Genérico')).toBe('Genérico');
    expect(toAuthError(null, 'Genérico')).toBe('Genérico');
  });

  it('el ingreso con llave sigue con su mensaje único: toUserError no mira los códigos de Auth', () => {
    expect(toUserError({ code: 'passkey_disabled', message: 'crudo' }, 'Genérico')).toBe('Genérico');
  });
});
