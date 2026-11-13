import { z } from 'zod';

// El teléfono se valida de verdad en el servidor con libphonenumber (@gymbros/crypto);
// acá solo se descartan los envíos vacíos.
export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1, 'Escribí tu nombre.').max(80, 'Máximo 80 caracteres.'),
  phone: z.string().trim().min(6, 'Revisá el número.').max(30, 'Revisá el número.'),
  adult: z.boolean().refine((v) => v, { message: 'Por ahora la app es solo para mayores de 18 años.' }),
  acceptTerms: z
    .boolean()
    .refine((v) => v, { message: 'Para continuar tenés que aceptar los términos y la privacidad.' }),
});

export type OnboardingInput = z.infer<typeof onboardingSchema>;

// Preferencias de avisos del perfil. La motivación (avisos automáticos) se apaga aparte: los recordatorios de
// cuota no dependen de ella.
export const preferencesSchema = z.object({ email: z.boolean(), push: z.boolean(), motivation: z.boolean() });
