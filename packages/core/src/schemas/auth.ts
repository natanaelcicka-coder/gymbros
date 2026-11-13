import { z } from 'zod';

// La contraseña mínima de 10 coincide con supabase/config.toml (auth.minimum_password_length).
const password = z.string().min(10, 'La contraseña necesita al menos 10 caracteres.').max(200);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Revisá el email.'));

export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'Escribí tu contraseña.').max(200),
});

// La aceptación queda registrada con fecha y versión en el perfil (onboarding); acá solo se exige.
export const signUpSchema = z.object({
  email,
  password,
  acceptTerms: z.boolean().refine((v) => v, {
    message: 'Para crear la cuenta tenés que aceptar los términos y la política de privacidad.',
  }),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({ password });

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
