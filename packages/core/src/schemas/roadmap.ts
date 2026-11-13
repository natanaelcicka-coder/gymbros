import { z } from 'zod';

// "Qué construimos después": el voto del dueño (app) y las opciones que carga la Admin.
export const roadmapVoteSchema = z.object({ gymId: z.uuid(), optionId: z.uuid() });

const blankToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const roadmapOptionSchema = z.object({
  id: z.preprocess(blankToNull, z.uuid({ error: 'La opción no es válida.' }).nullable()),
  title: z.string().trim().min(3, 'El título necesita al menos 3 caracteres.').max(80, 'El título tiene hasta 80 caracteres.'),
  description: z.preprocess(
    blankToNull,
    z.string().trim().max(240, 'La descripción tiene hasta 240 caracteres.').nullable(),
  ),
  active: z.boolean(),
  reason: z.string().trim().min(5, 'El motivo necesita al menos 5 caracteres.').max(500),
});

export type RoadmapOptionInput = z.infer<typeof roadmapOptionSchema>;
