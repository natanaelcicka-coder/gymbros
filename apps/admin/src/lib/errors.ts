// Traduce los códigos de private.fail('CODIGO') (P0001) a español. Nunca se muestra el código crudo.
const MESSAGES: Record<string, string> = {
  INVALID_INPUT: 'Revisá los datos.',
  NOT_FOUND: 'No encontramos lo que buscás.',
  FORBIDDEN: 'Tu rol no puede hacer esta acción.',
  MFA_REQUIRED: 'Volvé a verificar el segundo factor.',
  // La base pide un código del autenticador de hace menos de 5 minutos para las acciones graves.
  REAUTH_REQUIRED: 'Por seguridad, volvé a escribir el código de tu autenticador y probá de nuevo.',
  ALREADY_EXISTS: 'Eso ya existe.',
  INVOICE_OVERLAP: 'Hay otra factura en esas fechas. Revisá el período y volvé a intentar.',
  ALREADY_VOIDED: 'Esa factura ya estaba anulada.',
  INVOICE_HAS_PAYMENTS: 'Esa factura ya tiene pagos registrados y no se puede anular.',
  PAYMENT_EXCEEDS_BALANCE: 'El pago supera el saldo de la factura.',
  NOT_IN_TRIAL: 'Ese gimnasio no está en prueba.',
  FREE_PLAN_ALREADY_USED:
    'Quien creó ese gimnasio ya tiene otro en el plan Gratis o en prueba. Cambiale el plan a uno de los dos antes de reabrirlo.',
  GYM_IN_TRIAL: 'Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.',
  GYM_IN_COURTESY:
    'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
  PLAN_CHANGED_IN_PERIOD:
    'El plan, el precio o el descuento del gimnasio cambió desde que empezó ese período (o está en prueba), así que no sabemos qué precio cobrar. Escribí el monto a mano.',
  ROADMAP_FULL: 'Ya hay 8 opciones activas. Desactivá una antes de sumar otra.',
  // Cadenas: la Admin solo las lee, pero los códigos se traducen igual.
  GYM_IN_OTHER_CHAIN: 'Ese gimnasio ya está en otra cadena.',
  CHAIN_PLAN_FREE: 'Un gimnasio en el plan Gratis no puede estar en una cadena.',
  CHAIN_NOT_IN_PLAN:
    'La cadena está en solo lectura: el gimnasio del titular no tiene el plan Max, está suspendido o el titular ya no es su dueño.',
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
