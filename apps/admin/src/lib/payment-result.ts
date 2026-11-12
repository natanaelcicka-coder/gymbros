// La RPC devuelve { duplicate: true } sin error si la clave de idempotencia ya se usó:
// ese pago no se guardó de nuevo, así que no se puede responder "Listo.".
export function paymentResult(data: unknown): { error?: string; ok?: string } {
  if ((data as { duplicate?: unknown } | null)?.duplicate === true) {
    return { error: 'Ese pago ya estaba registrado. Recargá la página para cargar otro.' };
  }
  return { ok: 'Listo.' };
}
