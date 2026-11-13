'use server';

import { z } from 'zod';
import { getWorkspaces } from '@/server/workspaces';
import { MEMBER_FILTERS, searchMembers, type MemberSearchResult } from '@/server/member-search';

const schema = z.object({
  slug: z.string().min(1).max(80),
  query: z.string().max(80),
  archived: z.boolean(),
  filter: z.enum(MEMBER_FILTERS).nullable(),
});

/** Buscar por POST: el nombre o el teléfono no quedan en la URL ni en el historial (AGENTS §2.6). */
export async function searchMembersAction(input: z.input<typeof schema>): Promise<MemberSearchResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { rows: [], avatars: {}, error: true };

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === parsed.data.slug);
  if (!gym) return { rows: [], avatars: {}, error: true };

  return searchMembers({
    gymId: gym.gym_id,
    query: parsed.data.query,
    archived: parsed.data.archived,
    // El entrenador no ve plata; la RPC también lo rechaza.
    filter: parsed.data.filter === 'deuda' && gym.role === 'trainer' ? null : parsed.data.filter,
    // Ni contactos: con las pistas a la vista, probar números le confirmaría un teléfono completo.
    byPhone: gym.role !== 'trainer',
    // atajo: la búsqueda con texto trae solo los primeros 30; sumar paginado si un gimnasio lo pide.
    offset: 0,
  });
}
