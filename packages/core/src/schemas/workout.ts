import { z } from 'zod';

// Se admite coma o punto en el teclado decimal. El peso en blanco indica trabajo sin carga adicional.
export const workoutSetSchema = z.object({
  kg: z
    .string()
    .trim()
    .regex(/^(?:\d{1,4}(?:[.,]\d{1,3})?)?$/, 'Ingresá un peso positivo o 0. Por ejemplo, 12,5.')
    .transform((value) => Number(value.replace(',', '.'))),
  reps: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, 'Ingresá de 1 a 9999 repeticiones.')
    .transform(Number)
    .pipe(z.number().min(1, 'Ingresá al menos una repetición.')),
});
export type SetInputs = z.input<typeof workoutSetSchema>;
export type LoggedSet = z.output<typeof workoutSetSchema>;
