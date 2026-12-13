import { describe, expect, it } from 'vitest';
import { memberStatus } from './member-status';

const base = { today: '2026-11-15', plan_name: 'Mensual', next_due_date: null, free_pass: null };

describe('memberStatus', () => {
  it('al día, con y sin vencimiento próximo', () => {
    expect(memberStatus({ ...base, access_status: 'green' })).toMatchObject({ tone: 'ok', title: 'Pago al día' });
    expect(memberStatus({ ...base, access_status: 'green', next_due_date: '2026-12-01' }).detail).toBe(
      'Próximo vencimiento: 01/12/2026',
    );
  });

  it('pase libre vigente, no el programado', () => {
    const pass = { from: '2026-11-01', until: '2027-01-01' };
    expect(memberStatus({ ...base, access_status: 'green', free_pass: pass })).toMatchObject({
      title: 'Pase libre',
      detail: 'Tu pase libre termina el 01/01/2027',
    });
    expect(
      memberStatus({ ...base, access_status: 'green', free_pass: { from: '2026-12-01', until: '2027-01-01' } }).title,
    ).toBe('Pago al día');
  });

  it('amarillo: por vencer, hoy, o vencido dentro de la tolerancia', () => {
    expect(memberStatus({ ...base, access_status: 'yellow', next_due_date: '2026-11-18' })).toMatchObject({
      tone: 'soon',
      title: 'Vence pronto',
      detail: 'Vence el 18/11/2026',
    });
    expect(memberStatus({ ...base, access_status: 'yellow', next_due_date: '2026-11-15' }).detail).toBe('Vence hoy');
    expect(memberStatus({ ...base, access_status: 'yellow', next_due_date: '2026-11-12' }).title).toBe('Pago vencido');
  });

  it('rojo: atrasado con los días, o sin plan', () => {
    expect(memberStatus({ ...base, access_status: 'red', next_due_date: '2026-11-05' })).toMatchObject({
      tone: 'late',
      title: 'Pago atrasado',
      detail: 'Hace 10 días (venció el 05/11/2026)',
    });
    expect(memberStatus({ ...base, access_status: 'red', next_due_date: '2026-11-14' }).detail).toMatch(/^Hace 1 día /);
    expect(memberStatus({ ...base, access_status: 'red', plan_name: null })).toMatchObject({
      tone: 'none',
      title: 'Sin plan activo',
    });
    expect(memberStatus({ ...base, access_status: 'algo' }).tone).toBe('none');
  });
});
