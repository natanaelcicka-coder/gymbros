import { describe, expect, it } from 'vitest';
import { paymentResult } from './payment-result';

describe('paymentResult', () => {
  it('no confirma un pago que la RPC descartó por clave repetida', () => {
    const result = paymentResult({ duplicate: true });
    expect(result.ok).toBeUndefined();
    expect(result.error).toMatch(/ya estaba registrado/);
  });

  it('confirma el pago registrado', () => {
    expect(paymentResult({ payment_id: 'x' })).toEqual({ ok: 'Listo.' });
    expect(paymentResult(null)).toEqual({ ok: 'Listo.' });
  });
});
