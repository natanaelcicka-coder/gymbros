import { describe, expect, it, vi } from 'vitest';
import type { Row } from './gym-board';

// Sin config de vitest el alias @/ no resuelve: solo importa la regla de columnas, no los íconos ni las píldoras.
vi.mock('@/components/status-icons', () => ({ AlertIcon: () => null }));
vi.mock('./gym-pills', () => ({}));

const { columnOf } = await import('./gym-board');

const row = (status: string, saas_status: string) => ({ status, saas_status }) as Row;

describe('columnOf', () => {
  it('cerrado va a "Se fueron" y suspendido a "Con problemas de pago", sin importar la suscripción', () => {
    expect(columnOf(row('closed', 'active'))).toBe(3);
    expect(columnOf(row('closed', 'trialing'))).toBe(3);
    expect(columnOf(row('suspended', 'active'))).toBe(2);
  });

  it('un gimnasio activo va por su suscripción y lo desconocido cae en "Con problemas de pago"', () => {
    const statuses = ['trialing', 'active', 'past_due', 'suspended', 'cancelled', 'rara'];
    expect(statuses.map((s) => columnOf(row('active', s)))).toEqual([0, 1, 2, 2, 3, 2]);
  });
});
