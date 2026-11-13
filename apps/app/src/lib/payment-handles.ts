// Datos para pagar que el socio suele copiar de las instrucciones del gimnasio: alias y CBU/CVU.

export type PaymentHandles = {
  alias: string | null;
  account: { kind: 'CBU' | 'CVU'; value: string } | null;
};

// Alias del BCRA: 6 a 20 caracteres, letras, números y guiones; acá exigimos el formato palabra.palabra.palabra.
// Los bordes no aceptan letras, números ni un punto pegado a otra palabra, pero sí el punto final de una oración.
const ALIAS = /(?<![\p{L}\d.-])[a-z\d-]+\.[a-z\d-]+\.[a-z\d-]+(?![\p{L}\d-]|\.[\p{L}\d-])/giu;
// atajo: un dominio de 3 partes ("gym.com.ar") se parece a un alias; se descartan los terminados en estos dominios.
const DOMAIN_END = /\.(com|ar|net|org|io)$/i;
const ACCOUNT = /(?<!\d)\d{22}(?!\d)/;

export function findPaymentHandles(text: string): PaymentHandles {
  const alias =
    [...text.matchAll(ALIAS)]
      .map((m) => m[0])
      // Al menos una letra: "1.500.000" es un monto, no un alias.
      .find((a) => a.length >= 6 && a.length <= 20 && /[a-z]/i.test(a) && !DOMAIN_END.test(a)) ?? null;
  const digits = ACCOUNT.exec(text)?.[0] ?? null;
  // Las CVU (billeteras virtuales) empiezan con 000; las CBU, con el código del banco.
  const account = digits ? { kind: digits.startsWith('000') ? ('CVU' as const) : ('CBU' as const), value: digits } : null;
  return { alias, account };
}
