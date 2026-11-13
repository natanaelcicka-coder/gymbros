import { describe, expect, it } from 'vitest';
import { activeTab } from './nav';

const athlete = [{ href: '/inicio' }, { href: '/cuotas' }, { href: '/carnet' }, { href: '/avisos' }, { href: '/perfil' }];
const panel = [
  { href: '/panel/gym' },
  { href: '/panel/gym/socios' },
  { href: '/panel/gym/cobros/registrar' },
  { href: '/panel/gym/morosos' },
  { href: '/panel/gym/mas', rest: true },
];
const admin = [{ href: '/' }, { href: '/gimnasios' }, { href: '/mas', rest: true }];

describe('activeTab', () => {
  it.each([
    ['/inicio', athlete, 0],
    ['/carnet', athlete, 2],
    ['/panel/gym', panel, 0],
    ['/panel/gym/socios', panel, 1],
    ['/', admin, 0],
  ])('exacto: %s → %s', (pathname, items, expected) => {
    expect(activeTab(pathname, items)).toBe(expected);
  });

  it.each([
    ['/panel/gym/socios/1f0e', panel, 1],
    ['/panel/gym/cobros/registrar', panel, 2],
    ['/gimnasios/abc', admin, 1],
  ])('prefijo: %s → %s', (pathname, items, expected) => {
    expect(activeTab(pathname, items)).toBe(expected);
  });

  it('no confunde un prefijo de texto con una subruta', () => {
    expect(activeTab('/inicio-viejo', athlete)).toBe(-1);
  });

  it('el Inicio del panel no tapa a "Más" en una ruta que no es pestaña', () => {
    expect(activeTab('/panel/gym/planes', panel)).toBe(4);
    expect(activeTab('/panel/gym/mas', panel)).toBe(4);
    expect(activeTab('/usuarios', admin)).toBe(2);
  });

  it('sin coincidencia y sin "rest" devuelve -1', () => {
    expect(activeTab('/c/token', athlete)).toBe(-1);
    expect(activeTab('/x', [])).toBe(-1);
  });
});
