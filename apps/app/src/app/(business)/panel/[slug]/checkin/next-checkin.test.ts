import { describe, expect, it } from 'vitest';
import { nextCheckin, openingMark } from './next-checkin';

const at = (created_at: string) => ({ created_at });
// Como los manda recent_checkins: del más nuevo al más viejo.
const C = at('2026-11-13T15:00:04.12+00:00');
const B = at('2026-11-13T15:00:02.5+00:00');
const A = at('2026-11-13T15:00:01+00:00');

describe('nextCheckin', () => {
  it('al abrir el kiosco no muestra como recién llegado a quien entró antes', () => {
    const mark = openingMark([B, A]);
    expect(nextCheckin([B, A], mark)).toBeUndefined();
    // El que entra después sí.
    expect(nextCheckin([C, B, A], mark)).toBe(C);
  });

  it('si al abrir no había nadie, el primero que entra se muestra', () => {
    const mark = openingMark([]);
    expect(nextCheckin([], mark)).toBeUndefined();
    expect(nextCheckin([A], mark)).toBe(A);
  });

  it('en un pico muestra el más viejo sin ver: después de A viene B, no C', () => {
    expect(nextCheckin([C, B, A], A.created_at)).toBe(B);
    expect(nextCheckin([C, B, A], B.created_at)).toBe(C);
  });

  it('no repite el último que se mostró ni devuelve uno anterior', () => {
    expect(nextCheckin([C, B, A], C.created_at)).toBeUndefined();
    expect(nextCheckin([], C.created_at)).toBeUndefined();
  });

  it('ordena bien aunque Postgres recorte ceros de los microsegundos', () => {
    const early = at('2026-11-13T15:00:00.1+00:00');
    const late = at('2026-11-13T15:00:00.12+00:00');
    expect(nextCheckin([late, early], early.created_at)).toBe(late);
  });
});
