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
