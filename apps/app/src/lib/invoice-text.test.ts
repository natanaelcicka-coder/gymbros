import { describe, expect, it } from 'vitest';
import { adjustmentNote, invoiceTitle } from './invoice-text';

// Intl separa el signo de pesos con un espacio duro: se normaliza para comparar.
const plain = (text: string | null) => text?.replace(/\s/g, ' ');

describe('adjustmentNote', () => {
  it('sin ajustes no dice nada', () => {
    for (const none of ['0', '0.00', 0, null, undefined]) expect(adjustmentNote(none)).toBeNull();
  });

  it('negativo es descuento y positivo es recargo; el monto va sin signo', () => {
    expect(plain(adjustmentNote('-1500.00'))).toBe('Con descuento de $ 1.500,00');
    expect(plain(adjustmentNote('500.50'))).toBe('Incluye recargo de $ 500,50');
  });

  it('PostgREST manda los numeric como número', () => {
    expect(plain(adjustmentNote(-1500))).toBe('Con descuento de $ 1.500,00');
    expect(plain(adjustmentNote(500.5))).toBe('Incluye recargo de $ 500,50');
  });
});

describe('invoiceTitle', () => {
  it('plan mensual: el mes', () => {
    const periods = ['2026-10-01', '2026-11-01'];
    expect(invoiceTitle('2026-11-01', periods)).toBe('Cuota de noviembre 2026');
  });

  it('plan semanal: varias en el mes, cada una con la fecha de su período', () => {
    const periods = ['2026-10-27', '2026-11-03', '2026-11-10', '2026-11-17'];
    expect(periods.map((p) => invoiceTitle(p, periods))).toEqual([
      'Cuota de octubre 2026',
      'Cuota del 03/11/2026',
      'Cuota del 10/11/2026',
      'Cuota del 17/11/2026',
    ]);
  });
});
