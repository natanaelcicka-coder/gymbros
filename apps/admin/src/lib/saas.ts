// Textos y utilidades de promociones y suscripciones que comparten varias pantallas de la Admin.

export const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$/;

type PromoLike = {
  kind: string;
  plan_name?: string | null;
  free_days?: number | null;
  percent_off?: number | null;
  discount_months?: number | null;
};

/** "30 días gratis del plan Max" / "20 % de descuento por 3 meses". */
export function promoSummary(promo: PromoLike): string {
  if (promo.kind === 'free_days') {
    const days = promo.free_days ?? 0;
    return `${days} ${days === 1 ? 'día gratis' : 'días gratis'} del plan ${promo.plan_name ?? ''}`.trim();
  }
  const months = promo.discount_months ?? 0;
  return `${promo.percent_off ?? 0} % de descuento por ${months} ${months === 1 ? 'mes' : 'meses'}`;
}

export const PROMO_KIND_LABEL: Record<string, string> = { free_days: 'Días gratis', percent_off: 'Descuento' };

// Sin 0/O ni 1/I para que se pueda dictar; 32 letras: 256 % 32 = 0, sin sesgo.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Código aleatorio de 8 caracteres que cumple PROMO_CODE_RE. */
export function randomPromoCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

export const SUBSCRIPTION_LABEL: Record<string, string> = {
  trialing: 'en prueba',
  active: 'activa',
  past_due: 'con deuda',
  suspended: 'suspendida',
  cancelled: 'cancelada',
};

/** "2026-11-20" + 7 → "2026-11-27". Cuenta de fechas, no de plata. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
