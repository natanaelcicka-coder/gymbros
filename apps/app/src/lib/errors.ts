// Traduce los códigos de error de las RPC (private.fail('CODIGO')) a mensajes en español.
// Nunca mostrar el mensaje crudo de Postgres al usuario.
export const ERROR_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'Tu sesión venció. Volvé a ingresar.',
  FORBIDDEN: 'No tenés permiso para hacer esto.',
  MFA_REQUIRED: 'Para entrar al panel del gimnasio tenés que activar la verificación en dos pasos.',
  INVALID_INPUT: 'Revisá los datos ingresados.',
  NOT_FOUND: 'No encontramos lo que buscás.',
  ALREADY_EXISTS: 'Ya existe.',
  MEMBER_NUMBER_TAKEN: 'Ese número de socio ya lo tiene otra persona.',
  HANDLE_TAKEN: 'Ese @usuario ya lo usa otro gimnasio (o lo dejó hace menos de 90 días).',
  HANDLE_RESERVED: 'Ese @usuario está reservado. Probá con otro.',
  HANDLE_COOLDOWN: 'El @usuario se puede cambiar una vez cada 30 días.',
  NOT_ACCEPTING: 'Este gimnasio no recibe pedidos desde el buscador. Pedile el link o el QR en la recepción.',
  ALREADY_LINKED: 'Ya estás vinculado a este gimnasio.',
  ALREADY_VOIDED: 'Ese pago ya estaba anulado.',
  PLAN_IN_USE:
    'Ese plan tiene o tuvo socios, así que no se puede borrar. Desactivalo para que no se use en altas nuevas.',
  PLAN_PERIOD_IN_USE:
    'Ese plan tiene o tuvo socios, así que su duración no cambia. Creá un plan nuevo con la duración correcta, pasale los socios y desactivá este.',
  SAME_PLAN: 'Elegí un plan distinto del actual.',
  CANCEL_ALREADY_SCHEDULED: 'Ese plan ya tiene la baja programada. Solo se puede adelantar.',
  PLAN_LIMIT_REACHED: 'Llegaste al límite de socios activos de tu plan. Elegí un plan más grande para sumar más.',
  GYM_NOT_WRITABLE: 'El gimnasio está suspendido. Podés ver los datos, pero no hacer cambios.',
  FREE_PLAN_ALREADY_USED: 'Ya tenés un gimnasio en el plan Gratis o en prueba. Escribinos para sumar otro.',
  SLUG_TAKEN: 'Esa dirección ya está en uso. Probá con otra.',
  PROFILE_REQUIRED: 'Completá tu perfil para continuar.',
  ADULT_REQUIRED: 'Por ahora la app es solo para mayores de 18 años.',
  TOKEN_INVALID: 'El código o el link no es válido o ya venció.',
  NOT_A_MEMBER: 'No figurás como socio de este gimnasio. Consultá en la recepción.',
  RATE_LIMITED: 'Demasiados intentos. Esperá un momento y probá de nuevo.',
  NO_PRICE: 'El plan no tiene un precio vigente para esa fecha.',
  PRICE_IN_LEAD_WINDOW:
    'Las cuotas de esos días ya salieron con el precio actual. Elegí una fecha posterior a los días de anticipación de Configuración.',
  IMMUTABLE_ROW: 'Este registro no se puede modificar.',
  INVOICE_HAS_PAYMENTS: 'La cuota tiene pagos. Anulá los pagos primero.',
  DISCOUNT_EXCEEDS_BALANCE: 'El descuento supera el saldo de la cuota.',
  PHONE_TAKEN: 'Ese teléfono ya está verificado en otra cuenta.',
  HAS_ACTIVE_MEMBERSHIP: 'El socio tiene planes activos. Dalos de baja antes de archivarlo.',
  LAST_OWNER: 'El gimnasio tiene que tener al menos un dueño.',
  STAFF_LIMIT_REACHED: 'Llegaste al límite de personas del equipo de tu plan. Elegí un plan más grande para sumar más.',
  // Lo ve quien acepta la invitación, no el dueño.
  STAFF_INVITE_OVER_LIMIT:
    'El equipo de este gimnasio ya está completo para su plan actual. Pedile al dueño que revise el plan en GymBrOS.',
  EXPORT_LIMIT_REACHED:
    'Llegaste al límite de exportaciones de hoy de tu plan. Mañana podés exportar de nuevo, o elegí un plan más grande.',
  BRANCH_LIMIT_REACHED: 'Llegaste al límite de sedes de tu plan.',
  BRANCHES_NOT_IN_PLAN: 'Las sedes están en el plan Max. Mirá Plan GymBrOS para cambiarte.',
  // Lo ven también la recepción y el entrenador.
  FEATURE_NOT_IN_PLAN: 'Esta función no está en el plan del gimnasio. El dueño puede cambiarlo en Plan GymBrOS.',
  EMAIL_MISMATCH: 'Esta invitación es para otro email. Ingresá con la cuenta a la que te invitaron.',
  CONTACT_MISMATCH:
    'El teléfono de esta solicitud no coincide con el de la ficha. Abrí la ficha y tocá «Invitar a la app» para mandarle su link personal, o creá una ficha nueva.',
  IDEMPOTENCY_MISMATCH:
    'Ese cobro ya se registró con otros datos. Revisá la ficha del socio y anulalo si estaba mal.',
  // Lo ven el dueño y la recepción: no le habla solo al dueño.
  GYM_OVER_LIMIT:
    'El panel está en solo lectura porque el gimnasio tiene más socios activos de los que permite su plan. El dueño puede elegir un plan en Plan GymBrOS.',
  PROMO_INVALID: 'No encontramos ese código. Revisá que esté bien escrito.',
  PROMO_EXPIRED: 'Ese código ya venció.',
  PROMO_EXHAUSTED: 'Ese código ya se usó todas las veces posibles.',
  PROMO_ALREADY_USED: 'Ya usaste ese código en este gimnasio.',
  PROMO_NOT_APPLICABLE: 'Ese código no se puede usar con tu plan actual.',
  PROMO_ALREADY_ACTIVE: 'Ya tenés una promoción activa. Vas a poder usar otra cuando termine.',
  ALREADY_VOTED: 'Ya votaste esa idea este trimestre.',
  VOTES_EXHAUSTED: 'Ya usaste tus 3 votos de este trimestre. ¡Gracias!',
  PLAN_TOO_SMALL:
    'Ese plan no te alcanza: tenés más socios activos, sedes o equipo de los que permite. Elegí uno más grande.',
  // Llaves de acceso (passkeys): no salen de una RPC, las traduce passkeyError().
  PASSKEY_FAILED: 'No pudimos usar la llave de acceso. Probá de nuevo.',
  PASSKEY_CHALLENGE_EXPIRED: 'Pasaron más de 5 minutos y el pedido venció. Probá de nuevo.',
  PASSKEY_LIMIT_REACHED: 'Llegaste al máximo de llaves de acceso. Quitá una para agregar otra.',
  PASSKEY_MFA_REQUIRED:
    'Para agregar o quitar una llave de acceso primero tenés que ingresar el código de la verificación en dos pasos.',
  PASSKEY_DISABLED: 'Las llaves de acceso todavía no están disponibles.',
  PASSKEY_UNSUPPORTED: 'Este navegador no permite usar llaves de acceso. Actualizalo o probá con otro.',
  PASSKEY_ALREADY_REGISTERED: 'Este dispositivo ya tiene una llave de acceso de tu cuenta.',
  PASSKEY_NOT_RECOGNIZED:
    'No reconocimos esa llave de acceso. Puede que la hayan quitado de tu cuenta: entrá con tu contraseña.',
  // Mi progreso: guardar medidas exige el consentimiento vigente (distinto del CONSENT_REQUIRED de las cadenas).
  BODY_CONSENT_REQUIRED: 'Antes de guardar tus medidas tenés que aceptar cómo se usan.',
  // Cadenas y franquicias.
  GYM_IN_OTHER_CHAIN: 'Ese gimnasio ya está en una cadena. Tiene que salir de esa antes de sumarse a otra.',
  CHAIN_PLAN_FREE: 'Un gimnasio en el plan Gratis no puede estar en una cadena. Tiene que elegir un plan pago.',
  CHAIN_NOT_IN_PLAN:
    'La cadena está en solo lectura: el gimnasio del titular no tiene el plan Max. Podés ver los números, pero no hacer cambios.',
  CHAIN_HOME_GYM:
    'El gimnasio del titular no puede salir solo: hay que cerrar la cadena (en Cadena, en el panel de ese gimnasio).',
  NOT_SAME_CHAIN: 'Los dos gimnasios tienen que estar en la misma cadena.',
  CONSENT_REQUIRED: 'El socio no tiene la App: confirmá que él pidió el pase.',
};

const FALLBACK = 'Algo salió mal. Probá de nuevo en un momento.';

// Supabase Auth manda error.code en minúsculas; la ceremonia WebAuthn del navegador (auth-js), ERROR_*.
const PASSKEY_CODES: Record<string, string> = {
  webauthn_challenge_expired: 'PASSKEY_CHALLENGE_EXPIRED',
  webauthn_challenge_not_found: 'PASSKEY_CHALLENGE_EXPIRED',
  too_many_passkeys: 'PASSKEY_LIMIT_REACHED',
  insufficient_aal: 'PASSKEY_MFA_REQUIRED',
  passkey_disabled: 'PASSKEY_DISABLED',
  webauthn_credential_exists: 'PASSKEY_ALREADY_REGISTERED',
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: 'PASSKEY_ALREADY_REGISTERED',
  webauthn_credential_not_found: 'PASSKEY_NOT_RECOGNIZED',
  webauthn_verification_failed: 'PASSKEY_NOT_RECOGNIZED',
  over_request_rate_limit: 'RATE_LIMITED',
};

/**
 * Recibe el error de una llave de acceso (Supabase Auth o WebAuthn) y devuelve { code, message } para la UI.
 * Devuelve null si la persona cerró el cartel del navegador: cancelar no es un error.
 */
export function passkeyError(error: { code?: string; name?: string } | null | undefined) {
  if (error?.name === 'NotAllowedError' || error?.code === 'ERROR_CEREMONY_ABORTED') return null;
  const code = error?.code ?? '';
  return toUserError({
    code: 'P0001',
    message: Object.hasOwn(PASSKEY_CODES, code) ? PASSKEY_CODES[code] : 'PASSKEY_FAILED',
  });
}

/** redeem_promo_code devuelve los PROMO_* como { error: 'CODIGO' } (no como excepción). */
export function promoError(code: string) {
  return toUserError({ code: 'P0001', message: code }).message;
}

/**
 * set_my_body_sex responde ALREADY_EXISTS si la figura ya estaba elegida: el genérico "Ya existe." no dice que la
 * figura es fija (decisión del dueño del 14/11/2026). Lo usan el alta y "Mi progreso".
 */
export function bodySexError(error: { message?: string; code?: string }) {
  const { code, message } = toUserError(error);
  return code === 'ALREADY_EXISTS' ? 'Tu figura ya quedó elegida y no se puede cambiar.' : message;
}

/** Recibe el error de supabase-js (.rpc) y devuelve { code, message } para la UI. */
export function toUserError(error: { message?: string; code?: string } | null | undefined) {
  const code = error?.message?.trim() ?? '';
  // hasOwn y no `in`: "toString" o "constructor" no son códigos.
  if (error?.code === 'P0001' && Object.hasOwn(ERROR_MESSAGES, code)) {
    return { code, message: ERROR_MESSAGES[code]! };
  }
  return { code: 'UNKNOWN', message: FALLBACK };
}
