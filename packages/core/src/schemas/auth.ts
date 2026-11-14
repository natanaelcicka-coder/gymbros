import { z } from 'zod';

// La contraseña mínima de 10 coincide con supabase/config.toml (auth.minimum_password_length).
const password = z
  .string()
  .min(10, 'La contraseña necesita al menos 10 caracteres.')
  .max(200, 'La contraseña puede tener hasta 200 caracteres.');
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

// Cambio de contraseña con la sesión abierta (Configuración de la Admin): se escribe dos veces para no guardar un error de tipeo.
export const changePasswordSchema = z
  .object({ password, confirm: z.string() })
  // Supabase Auth corta en 72 bytes (bcrypt): se avisa antes de gastar el código del segundo factor.
  .refine((value) => new TextEncoder().encode(value.password).length <= 72, {
    path: ['password'],
    message: 'La contraseña puede tener hasta 72 caracteres.',
  })
  .refine((value) => value.password === value.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden.' });

// Ingreso con llave de acceso: lo que devuelve navigator.credentials.get() ya serializado
// (AuthenticationResponseJSON de WebAuthn). Los campos que no están acá se descartan.
const base64url = (max: number) => z.base64url().min(1).max(max);
// Un id de credencial tiene hasta 1023 bytes: 1364 caracteres en base64url.
const credentialId = base64url(1400);
const authenticatorAttachment = z.enum(['platform', 'cross-platform']).optional();
// Las extensiones pasan tal cual a Auth, pero con tope: nadie manda megas por acá.
const clientExtensionResults = z
  .record(z.string().max(64), z.unknown())
  .refine((value) => {
    // Los argumentos de una Server Action pueden traer BigInt o ciclos: JSON.stringify tira y eso es un rechazo, no un 500.
    try {
      return JSON.stringify(value).length <= 2048;
    } catch {
      return false;
    }
  })
  .default({});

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
    authenticatorAttachment,
    clientExtensionResults,
  }),
});

// Alta de una llave desde la Admin: lo que devuelve navigator.credentials.create() ya serializado
// (RegistrationResponseJSON de WebAuthn) más el nombre que eligió la persona.
export const passkeyRegisterSchema = z.object({
  challengeId: z.uuid(),
  credential: z.object({
    id: credentialId,
    rawId: credentialId,
    type: z.literal('public-key'),
    response: z.object({
      clientDataJSON: base64url(4096),
      // Sin atestación pesa menos de 1 KB; con los certificados del fabricante, varios.
      attestationObject: base64url(16384),
      // Texto libre y no un enum: WebAuthn pide aceptar transportes desconocidos; rechazarlos deja una llave huérfana en el dispositivo.
      transports: z.array(z.string().min(1).max(32)).max(8).optional(),
      publicKeyAlgorithm: z.number().int().optional(),
      publicKey: base64url(2048).optional(),
      authenticatorData: base64url(4096).optional(),
    }),
    authenticatorAttachment,
    clientExtensionResults,
  }),
  name: z.string().trim().max(60),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
