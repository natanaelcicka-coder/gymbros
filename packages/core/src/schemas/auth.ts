import { z } from "zod";

// La contraseña mínima de 10 coincide con supabase/config.toml (auth.minimum_password_length).
const password = z
  .string()
  .min(10, "La contraseña necesita al menos 10 caracteres.")
  .max(200);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Revisá el email."));

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "Escribí tu contraseña.").max(200),
});

export const signUpSchema = z.object({ email, password });

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({ password });

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
