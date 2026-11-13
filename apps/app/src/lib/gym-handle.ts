import { slugify } from '@gymbros/core';

// La misma regla que gyms.slug y createGymSchema.
export const HANDLE_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export type HandleCheck = {
  available: boolean;
  reason: 'FORMAT' | 'RESERVED' | 'TAKEN' | null;
  suggestions: string[];
};

/** "@Mi-Gym " → "mi-gym": lo que la gente escribe en el campo del @usuario. */
export function normalizeHandle(input: string): string {
  return input.trim().replace(/^@+/, '').trim().toLowerCase();
}

/** /panel/nuevo con el nombre, el @, la sede y el código de promoción ya elegidos, para que no se pierdan en el alta. */
export function newGymPath({
  name,
  slug,
  branch = 'Central',
  code = '',
}: {
  name: string;
  slug: string;
  branch?: string;
  code?: string;
}) {
  const params = new URLSearchParams({ nombre: name.trim(), usuario: slug, sede: branch.trim() });
  if (code) params.set('codigo', code);
  return `/panel/nuevo?${params}`;
}

type Param = string | string[] | undefined;
const one = (value: Param) => (typeof value === 'string' ? value : '');

/**
 * Lee lo que trae /panel/nuevo por la URL. Viene de afuera (se puede editar a mano),
 * así que se recorta y el @ pasa por slugify: lo peor que puede pasar es un campo vacío.
 */
export function readNewGymPrefill(params: { nombre?: Param; usuario?: Param; sede?: Param; codigo?: Param }) {
  return {
    name: one(params.nombre).trim().slice(0, 120),
    slug: slugify(one(params.usuario)),
    branch: one(params.sede).trim().slice(0, 80) || 'Central',
    // Solo lo que puede tener un código; si no es válido, la action lo dice al enviar.
    code: one(params.codigo)
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 32),
  };
}
