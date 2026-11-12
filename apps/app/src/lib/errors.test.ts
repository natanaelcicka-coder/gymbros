import { describe, expect, it } from 'vitest';
import { toUserError } from './errors';

const FALLBACK = 'Algo salió mal. Probá de nuevo en un momento.';

describe('toUserError', () => {
  it('traduce un código conocido de private.fail', () => {
    expect(toUserError({ code: 'P0001', message: ' FORBIDDEN ' })).toEqual({
      code: 'FORBIDDEN',
      message: 'No tenés permiso para hacer esto.',
    });
  });

  // El mensaje crudo de Postgres puede traer nombres de tablas o datos: nunca llega a la pantalla.
  it.each([
    { code: '23505', message: 'duplicate key value violates unique constraint "gym_members_pkey"' },
    { code: '23505', message: 'FORBIDDEN' },
    { code: 'P0001', message: 'CODIGO_QUE_NO_EXISTE' },
    { code: 'P0001', message: 'toString' },
    {},
    null,
    undefined,
  ])('%j cae en el mensaje genérico', (error) => {
    expect(toUserError(error)).toEqual({ code: 'UNKNOWN', message: FALLBACK });
  });
});
