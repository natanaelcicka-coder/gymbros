import { describe, expect, it } from 'vitest';
import { chainPeriod, monthPresets, previousPeriod } from './chain-period';

describe('período del panel de la cadena', () => {
  it('este mes y el mes anterior, también en enero', () => {
    expect(monthPresets('2026-11-14')).toEqual({
      thisMonth: { from: '2026-11-01', to: '2026-11-14' },
      previousMonth: { from: '2026-10-01', to: '2026-10-31' },
    });
    expect(monthPresets('2027-01-05').previousMonth).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('compara el mismo tramo del mes anterior', () => {
    expect(previousPeriod('2026-11-01', '2026-11-14')).toEqual({ from: '2026-10-01', to: '2026-10-14' });
    // Mes entero contra mes entero, aunque tengan distinta cantidad de días.
    expect(previousPeriod('2026-11-01', '2026-11-30')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    // El 30 de marzo no existe en febrero: hasta el último día.
    expect(previousPeriod('2026-03-01', '2026-03-30')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousPeriod('2027-01-01', '2027-01-10')).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });

  it('un rango suelto se compara con los mismos días justo antes', () => {
    expect(previousPeriod('2026-11-10', '2026-11-16')).toEqual({ from: '2026-11-03', to: '2026-11-09' });
    expect(previousPeriod('2026-10-15', '2026-11-14')).toEqual({ from: '2026-09-14', to: '2026-10-14' });
  });

  it('una URL inválida o de más de 366 días cae en este mes', () => {
    const today = '2026-11-14';
    for (const [desde, hasta] of [
      [undefined, undefined],
      ['2026-11-20', '2026-11-01'],
      ['2025-01-01', '2026-11-14'],
      ['ayer', 'hoy'],
      ['2026-02-30', '2026-03-01'],
      ['2026-02-32', '2026-03-01'],
    ] as const) {
      expect(chainPeriod(desde, hasta, today), `${desde}-${hasta}`).toMatchObject({
        from: '2026-11-01',
        to: '2026-11-14',
        preset: 'this_month',
        // Sin rango en la URL no hay nada que avisar; con uno que no sirve, sí.
        invalid: desde !== undefined,
      });
    }
    expect(chainPeriod('2026-10-05', '2026-10-20', today).invalid).toBe(false);
    expect(chainPeriod('2026-10-01', '2026-10-31', today).preset).toBe('previous_month');
    expect(chainPeriod('2026-10-05', '2026-10-20', today)).toMatchObject({ preset: 'range', from: '2026-10-05' });
  });
});
