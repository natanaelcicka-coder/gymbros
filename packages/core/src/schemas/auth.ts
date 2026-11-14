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

// Ingreso con llave de acceso: lo que devuelve navigator.credentials.get() ya serializado
// (AuthenticationResponseJSON de WebAuthn). Los campos que no están acá se descartan.
const base64url = (max: number) => z.base64url().min(1).max(max);
// Un id de credencial tiene hasta 1023 bytes: 1364 caracteres en base64url.
const credentialId = base64url(1400);

export const passkeyVerifySchema = z.object({
  challengeId: z.uuid(),
  credential: z.object({
    id: credentialId,
    rawId: credentialId,
    type: z.literal('public-key'),
    response: z.object({
      clientDataJSON: base64url(4096),
      authenticatorData: base64url(4096),
      signature: base64url(4096),
      userHandle: base64url(128).optional(),
    }),
    authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
    // Las extensiones pasan tal cual a Auth, pero con tope: nadie manda megas por acá.
    clientExtensionResults: z
      .record(z.string().max(64), z.unknown())
      .refine((value) => JSON.stringify(value).length <= 2048)
      .default({}),
  }),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
