import { describe, expect, it } from 'vitest';
import { safeNextPath } from '@gymbros/core';
import { newGymPath, normalizeHandle, readNewGymPrefill } from './gym-handle';

describe('normalizeHandle', () => {
  it('saca la arroba, los espacios y las mayúsculas', () => {
    expect(normalizeHandle('  @@Mi-Gym ')).toBe('mi-gym');
  });
});

describe('newGymPath', () => {
  it('codifica el nombre y sobrevive a safeNextPath como next del alta', () => {
    const path = newGymPath({ name: ' Ñandú & Co ', slug: 'nandu-co' });
    expect(path).toBe('/panel/nuevo?nombre=%C3%91and%C3%BA+%26+Co&usuario=nandu-co&sede=Central');
    expect(safeNextPath(path)).toBe(path);
    // Ida y vuelta por /signup?next=… y /auth/confirm?next=…
    const signup = new URL(`http://x/signup?next=${encodeURIComponent(path)}`);
    expect(signup.searchParams.get('next')).toBe(path);
  });
});

describe('readNewGymPrefill', () => {
  it('el código de promoción viaja por la URL y vuelve en mayúsculas', () => {
    const path = newGymPath({ name: 'Ñandú', slug: 'nandu', code: 'MAX-30' });
    expect(path).toBe('/panel/nuevo?nombre=%C3%91and%C3%BA&usuario=nandu&sede=Central&codigo=MAX-30');
    expect(safeNextPath(path)).toBe(path);
    expect(readNewGymPrefill(Object.fromEntries(new URL(`http://x${path}`).searchParams)).code).toBe('MAX-30');
    expect(readNewGymPrefill({ codigo: ' max 30<b>' }).code).toBe('MAX30B');
  });

  it('lee los datos que trae la URL', () => {
    const params = Object.fromEntries(new URL(`http://x${newGymPath({ name: 'Ñandú', slug: 'nandu' })}`).searchParams);
    expect(readNewGymPrefill(params)).toEqual({ name: 'Ñandú', slug: 'nandu', branch: 'Central', code: '' });
  });

  it('limpia lo que alguien editó a mano', () => {
    expect(readNewGymPrefill({ nombre: `  ${'a'.repeat(200)}`, usuario: '<script>Hola Mundo', sede: '   ' })).toEqual({
      name: 'a'.repeat(120),
      slug: 'script-hola-mundo',
      branch: 'Central',
      code: '',
    });
  });

  it('ignora parámetros repetidos o ausentes', () => {
    expect(readNewGymPrefill({ nombre: ['a', 'b'] })).toEqual({ name: '', slug: '', branch: 'Central', code: '' });
  });
});
