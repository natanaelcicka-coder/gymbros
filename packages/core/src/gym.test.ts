import { describe, expect, it } from 'vitest';
import { slugify } from './slug';
import { createGymSchema } from './schemas/gym';

describe('slugify', () => {
  it.each([
    ['Gimnasio Ñandú FC', 'gimnasio-nandu-fc'],
    ['  --Hola   Mundo!! ', 'hola-mundo'],
    ['Gym & Co. 2', 'gym-co-2'],
    ['ÁÉÍÓÚ', 'aeiou'],
  ])('%s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('corta en 40 caracteres y no termina en guion', () => {
    const slug = slugify('a'.repeat(30) + ' ' + 'b'.repeat(30));
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('createGymSchema', () => {
  it('acepta un gimnasio válido y normaliza el slug', () => {
    const parsed = createGymSchema.safeParse({ name: ' Gym Norte ', slug: 'Gym-Norte', branchName: 'Central' });
    expect(parsed.success && parsed.data).toMatchObject({ name: 'Gym Norte', slug: 'gym-norte' });
  });

  it('rechaza slug corto, con mayúsculas raras o guiones en las puntas', () => {
    for (const slug of ['ab', '-gym', 'gym-', 'gym norte', 'gym_norte']) {
      expect(createGymSchema.safeParse({ name: 'Gym', slug, branchName: 'C' }).success).toBe(false);
    }
  });
});
