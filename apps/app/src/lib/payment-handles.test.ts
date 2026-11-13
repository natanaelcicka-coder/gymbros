import { describe, expect, it } from 'vitest';
import { findPaymentHandles } from './payment-handles';

describe('findPaymentHandles', () => {
  it('encuentra el alias, aunque cierre la oración', () => {
    expect(findPaymentHandles('Transferí al alias gym.fuerza.mp.').alias).toBe('gym.fuerza.mp');
    expect(findPaymentHandles('Alias: MATI-GYM.PAGOS.MP\nGracias').alias).toBe('MATI-GYM.PAGOS.MP');
  });

  it('encuentra una CBU y una CVU', () => {
    expect(findPaymentHandles('CBU 2850590940090418135201 a nombre de Fuerza SRL').account).toEqual({
      kind: 'CBU',
      value: '2850590940090418135201',
    });
    expect(findPaymentHandles('CVU: 0000003100010000000001').account).toEqual({
      kind: 'CVU',
      value: '0000003100010000000001',
    });
  });

  it('ignora oraciones comunes, montos, dominios y números de otro largo', () => {
    const text =
      'Pagá en recepción. Efectivo o débito. La cuota es $1.500.000 y la web es fuerza.com.ar. Tel 11.4444.5555. ' +
      'Cuenta 12345678901234567890123.';
    expect(findPaymentHandles(text)).toEqual({ alias: null, account: null });
  });

  it('descarta alias demasiado cortos o largos', () => {
    expect(findPaymentHandles('a.b.c').alias).toBeNull();
    expect(findPaymentHandles('gimnasio.fuerzatotal.mercadopago').alias).toBeNull();
  });

  it('sin datos para copiar devuelve todo en null', () => {
    expect(findPaymentHandles('')).toEqual({ alias: null, account: null });
  });

  it('con alias y CBU devuelve los dos', () => {
    const handles = findPaymentHandles('Alias gym.fuerza.mp o CBU 2850590940090418135201');
    expect(handles.alias).toBe('gym.fuerza.mp');
    expect(handles.account?.kind).toBe('CBU');
  });
});
