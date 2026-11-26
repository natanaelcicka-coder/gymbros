import { describe, expect, it } from 'vitest';
import { adjustmentNote } from './invoice-text';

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
