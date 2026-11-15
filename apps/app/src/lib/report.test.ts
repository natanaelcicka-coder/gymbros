import { describe, expect, it } from 'vitest';
import { methodRows, reportPdfTitle } from './report';

describe('methodRows', () => {
  it('ordena los medios siempre igual y deja los montos como vienen', () => {
    expect(methodRows({ other: '10.00', cash: '1500.50', card: '200.00', transfer: '3000.00' })).toEqual([
      { label: 'Efectivo', amount: '1500.50' },
      { label: 'Transferencia', amount: '3000.00' },
      { label: 'Tarjeta', amount: '200.00' },
      { label: 'Otro', amount: '10.00' },
    ]);
  });

  it('un medio desconocido va al final con su código; sin cobros, nada', () => {
    expect(methodRows({ crypto: '5.00', mercadopago_gym: '99.99' })).toEqual([
      { label: 'Mercado Pago', amount: '99.99' },
      { label: 'crypto', amount: '5.00' },
    ]);
    expect(methodRows({})).toEqual([]);
  });
});

describe('reportPdfTitle', () => {
  it('arma el nombre del archivo con el gimnasio y el período en dd-mm-aaaa', () => {
    expect(reportPdfTitle('Iron Gym', '2026-11-01', '2026-11-15')).toBe(
      'Reporte Iron Gym del 01-11-2026 al 15-11-2026',
    );
  });

  it('saca los caracteres que no van en un nombre de archivo', () => {
    expect(reportPdfTitle('Fit/Box: "Centro"', '2026-10-01', '2026-10-31')).toBe(
      'Reporte Fit Box Centro del 01-10-2026 al 31-10-2026',
    );
  });
});
