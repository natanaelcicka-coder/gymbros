import { z } from 'zod';

// Los mismos límites que valida la RPC create_gym (03 §5.2).
export const createGymSchema = z.object({
  name: z.string().trim().min(2, 'El nombre necesita al menos 2 caracteres.').max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Usá entre 3 y 40 letras minúsculas, números o guiones.'),
  branchName: z.string().trim().min(1, 'Poné el nombre de la primera sucursal.').max(80),
});

export type CreateGymInput = z.infer<typeof createGymSchema>;
