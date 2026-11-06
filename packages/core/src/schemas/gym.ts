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

// Los rangos repiten los `check` de la tabla gym_settings (T14).
export const updateGymSchema = z.object({
  gymId: z.uuid(),
  name: z.string().trim().min(2, 'El nombre necesita al menos 2 caracteres.').max(120),
  paymentInstructions: z.string().max(500, 'Máximo 500 caracteres.').optional(),
});

export const gymSettingsSchema = z.object({
  gymId: z.uuid(),
  graceDays: z.coerce.number().int().min(0).max(60),
  dueSoonDays: z.coerce.number().int().min(0).max(30),
  invoiceLeadDays: z.coerce.number().int().min(0).max(31),
  lateFeeType: z.enum(['none', 'fixed', 'percent']),
  lateFeeValue: z.string().trim(),
  lateFeeAfterDays: z.coerce.number().int().min(0).max(90),
  inactivityAlertDays: z.coerce.number().int().min(3).max(90),
});

export const branchSchema = z.object({
  gymId: z.uuid(),
  name: z.string().trim().min(1, 'Poné un nombre.').max(80),
  address: z.string().max(200).optional(),
});

export const updateBranchSchema = branchSchema.omit({ gymId: true }).extend({
  branchId: z.uuid(),
  active: z.boolean(),
});
