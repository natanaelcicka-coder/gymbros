import { describe, expect, it } from 'vitest';
import { methodRows, reportPdfFilename } from './report';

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

describe('reportPdfFilename', () => {
  it('arma el nombre del archivo con el gimnasio y el período', () => {
    expect(reportPdfFilename('iron-club', '2026-11-01', '2026-11-15')).toBe(
      'reporte-iron-club-2026-11-01-al-2026-11-15.pdf',
    );
  });
});
