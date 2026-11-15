// Traduce los códigos de private.fail('CODIGO') (P0001) a español. Nunca se muestra el código crudo.
const MESSAGES: Record<string, string> = {
  INVALID_INPUT: 'Revisá los datos.',
  NOT_FOUND: 'No encontramos lo que buscás.',
  FORBIDDEN: 'Tu rol no puede hacer esta acción.',
  MFA_REQUIRED: 'Volvé a verificar el segundo factor.',
  ALREADY_EXISTS: 'Eso ya existe.',
  ALREADY_VOIDED: 'Esa factura ya estaba anulada.',
  PAYMENT_EXCEEDS_BALANCE: 'El pago supera el saldo de la factura.',
  NOT_IN_TRIAL: 'Ese gimnasio no está en prueba.',
  GYM_IN_TRIAL: 'Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.',
  GYM_IN_COURTESY:
    'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
  ROADMAP_FULL: 'Ya hay 8 opciones activas. Desactivá una antes de sumar otra.',
  // Llaves de acceso: códigos de Supabase Auth (en minúsculas), los traduce toAuthError().
  too_many_passkeys: 'Llegaste al máximo de llaves de acceso. Quitá una para agregar otra.',
  webauthn_challenge_expired: 'Pasaron más de 5 minutos y el pedido venció. Probá de nuevo con un código nuevo.',
  insufficient_aal: 'Volvé a verificar el segundo factor.',
  passkey_disabled: 'Las llaves de acceso todavía no están disponibles.',
  webauthn_credential_exists: 'Este dispositivo ya tiene una llave de acceso de tu cuenta.',
  // Cambio de contraseña desde Configuración: también códigos de Supabase Auth.
  same_password: 'Esa ya es tu contraseña. Elegí otra.',
  weak_password: 'Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.',
  // Proyectos con "secure password change": Auth pide una sesión reciente.
  reauthentication_needed: 'Por seguridad, cerrá sesión, volvé a entrar y probá de nuevo.',
  over_request_rate_limit: 'Demasiados intentos. Esperá un momento y probá de nuevo.',
  // Cadenas: la Admin solo las lee, pero los códigos se traducen igual.
  GYM_IN_OTHER_CHAIN: 'Ese gimnasio ya está en otra cadena.',
  CHAIN_PLAN_FREE: 'Un gimnasio en el plan Gratis no puede estar en una cadena.',
  CHAIN_NOT_IN_PLAN: 'La cadena está en solo lectura: el gimnasio del titular no tiene el plan Max.',
  CHAIN_HOME_GYM: 'El gimnasio del titular no puede salir de la cadena.',
  NOT_SAME_CHAIN: 'Los dos gimnasios tienen que estar en la misma cadena.',
  CONSENT_REQUIRED: 'Falta confirmar que el socio pidió el pase.',
};

/** Mensaje para la UI. `overrides` cambia el texto de un código para una acción puntual. */
export function toUserError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string,
  overrides: Record<string, string> = {},
) {
  const code = error?.code === 'P0001' ? (error.message?.trim() ?? '') : '';
  // hasOwn y no `in`: "toString" o "constructor" no son códigos.
  if (Object.hasOwn(overrides, code)) return overrides[code]!;
  if (Object.hasOwn(MESSAGES, code)) return MESSAGES[code]!;
  return fallback;
}

/** Igual que toUserError, para Supabase Auth: el código viene directo en error.code y no dentro de un P0001. */
export function toAuthError(error: { code?: string } | null | undefined, fallback: string) {
  return toUserError({ code: 'P0001', message: error?.code }, fallback);
}
