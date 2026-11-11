import { describe, expect, it } from 'vitest';
import { openDebt } from './debt';

describe('openDebt', () => {
  it('no cuenta las cuotas anuladas ni las pagadas', () => {
    expect(
      openDebt([
        { balance: '30000.00', status: 'open' },
        { balance: '30000.00', status: 'void' },
        { balance: '0.00', status: 'paid' },
        { balance: '1500.50', status: 'partial' },
      ]),
    ).toBe('31500.50');
  });

  it('sin cuotas pendientes da cero', () => {
    expect(openDebt([{ balance: '30000.00', status: 'void' }])).toBe('0.00');
  });
});
