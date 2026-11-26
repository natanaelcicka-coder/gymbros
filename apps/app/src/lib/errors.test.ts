import { describe, expect, it } from 'vitest';
import { passkeyError, toUserError } from './errors';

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

describe('passkeyError', () => {
  // Se mapea por error.code (Supabase Auth) o por el ERROR_* de WebAuthn; el mensaje en inglés ni se mira.
  it.each([
    ['webauthn_challenge_expired', 'PASSKEY_CHALLENGE_EXPIRED'],
    ['too_many_passkeys', 'PASSKEY_LIMIT_REACHED'],
    ['insufficient_aal', 'PASSKEY_MFA_REQUIRED'],
    ['passkey_disabled', 'PASSKEY_DISABLED'],
    ['passkey_unsupported', 'PASSKEY_UNSUPPORTED'],
    ['webauthn_credential_exists', 'PASSKEY_ALREADY_REGISTERED'],
    ['ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED', 'PASSKEY_ALREADY_REGISTERED'],
    ['webauthn_credential_not_found', 'PASSKEY_NOT_RECOGNIZED'],
    ['over_request_rate_limit', 'RATE_LIMITED'],
  ])('%s → %s, con texto en español', (authCode, code) => {
    const result = passkeyError({ code: authCode });
    expect(result?.code).toBe(code);
    expect(result?.message).not.toBe(FALLBACK);
  });

  it('el dispositivo que ya tiene una llave de la cuenta lo dice, aunque el navegador no mande código', () => {
    expect(passkeyError({ name: 'InvalidStateError' })?.code).toBe('PASSKEY_ALREADY_REGISTERED');
  });

  it('cerrar el cartel del navegador no es un error', () => {
    expect(passkeyError({ name: 'NotAllowedError', code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY' })).toBeNull();
    expect(passkeyError({ name: 'AbortError', code: 'ERROR_CEREMONY_ABORTED' })).toBeNull();
  });

  // "Browser does not support WebAuthn" llega sin código: tampoco se muestra crudo.
  it.each([{ code: 'codigo_nuevo_de_auth' }, { code: 'toString' }, { name: 'AuthUnknownError' }, {}, null, undefined])(
    '%j cae en el mensaje genérico de llaves',
    (error) => {
      expect(passkeyError(error)).toEqual({
        code: 'PASSKEY_FAILED',
        message: 'No pudimos usar la llave de acceso. Probá de nuevo.',
      });
    },
  );
});
