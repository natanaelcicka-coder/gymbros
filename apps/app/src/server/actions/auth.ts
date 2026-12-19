'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  homeFor,
  resetPasswordSchema,
  safeNextPath,
  signInSchema,
  signUpSchema,
} from '@gymbros/core';
import { ERROR_MESSAGES } from '@/lib/errors';
import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/legal';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { getWorkspaces } from '@/server/workspaces';

export type AuthState = { error?: string; notice?: string };

// Mensajes genéricos: nunca revelan si un email existe (AGENTS.md §2 y 05 §4).
const LOGIN_ERROR = 'Email o contraseña incorrectos.';
const RECOVERY_REQUIRED = 'Por seguridad, pedí un link nuevo desde "Olvidé mi contraseña".';
const RESET_NOTICE = 'Si el email está registrado, te mandamos un link para crear una contraseña nueva.';
const SIGNUP_NOTICE = 'Si el email es nuevo, te mandamos un link para confirmar la cuenta.';
const SIGNUP_FAILED = 'No pudimos crear la cuenta. Probá de nuevo en unos minutos.';
const WEAK_PASSWORD = 'Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.';

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const requestedNext = (formData: FormData) => safeNextPath(field(formData, 'next'), '/inicio');

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse({
    email: field(formData, 'email'),
    password: field(formData, 'password'),
  });
  if (!parsed.success) return { error: LOGIN_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  // 429: si decimos "contraseña incorrecta" reintentan y el bloqueo se alarga.
  if (error?.status === 429) return { error: ERROR_MESSAGES.RATE_LIMITED };
  if (error) return { error: LOGIN_ERROR };

  const next = requestedNext(formData);
  redirect(field(formData, 'next') ? next : homeFor(await getWorkspaces()));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse({
    email: field(formData, 'email'),
    password: field(formData, 'password'),
    acceptTerms: formData.get('acceptTerms') === 'on',
  });
  if (!parsed.success) {
    const termsIssue = parsed.error.issues.find((issue) => issue.path[0] === 'acceptTerms');
    return {
      error: termsIssue?.message ?? 'Revisá el email y usá una contraseña de al menos 10 caracteres.',
    };
  }

  const next = requestedNext(formData);
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${appUrl()}/auth/confirm?next=${encodeURIComponent(next)}`,
      // Queda en raw_user_meta_data. intent: para el embudo del Admin. Las versiones aceptadas: para no
      // volver a pedir la casilla en el onboarding (ahí se registra con fecha en el perfil). Lo puede
      // editar el propio usuario: nunca sirve para dar permisos.
      data: {
        ...(next.startsWith('/panel/nuevo') ? { intent: 'owner' } : {}),
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
      },
    },
  });
  // 429: Auth cortó por límite y no mandó nada; decir "te mandamos un link" sería mentira.
  if (error?.status === 429) return { error: ERROR_MESSAGES.RATE_LIMITED };
  // Auth la revisa antes de mirar si el email existe: avisarlo no revela nada.
  if (error?.code === 'weak_password') return { error: WEAK_PASSWORD };
  // El 422 que queda es "el email ya tiene cuenta": mismo aviso que un alta nueva, para no revelarlo.
  if (error && error.status !== 422) return { error: SIGNUP_FAILED };
  return { notice: SIGNUP_NOTICE };
}

export async function signInWithGoogle(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const next = requestedNext(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${appUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error || !data.url) return { error: 'No pudimos abrir Google. Probá de nuevo.' };
  redirect(data.url);
}

export async function forgotPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = forgotPasswordSchema.safeParse({
    email: field(formData, 'email'),
  });
  if (!parsed.success) return { error: 'Revisá el email.' };

  // /auth/confirm manda toda recuperación a /auth/reset; `next` es a dónde vuelve después de guardar la contraseña.
  const next = safeNextPath(field(formData, 'next'), '/auth/reset');
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${appUrl()}/auth/confirm?next=${encodeURIComponent(next)}`,
  });
  return { notice: RESET_NOTICE }; // siempre el mismo mensaje, exista o no la cuenta
}

// Solo se cambia la contraseña si la sesión salió de un link de recuperación reciente:
// así un celular desbloqueado con la sesión abierta no alcanza para entrar a /auth/reset y cambiarla.
const RECOVERY_WINDOW_SECONDS = 15 * 60;
function hasFreshRecovery(amr: unknown, nowSeconds = Date.now() / 1000) {
  return (
    Array.isArray(amr) &&
    amr.some(
      (entry) =>
        (entry?.method === 'recovery' || entry?.method === 'otp') &&
        typeof entry.timestamp === 'number' &&
        nowSeconds - entry.timestamp <= RECOVERY_WINDOW_SECONDS,
    )
  );
}

export async function resetPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = resetPasswordSchema.safeParse({
    password: field(formData, 'password'),
  });
  if (!parsed.success) return { error: 'Usá una contraseña de al menos 10 caracteres.' };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!hasFreshRecovery(claims?.claims.amr)) return { error: RECOVERY_REQUIRED };

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  // Con MFA activo, Auth exige aal2 para cambiar la contraseña: falta el código, no venció el link.
  if (error?.code === 'insufficient_aal') redirect('/seguridad/mfa?next=/auth/reset');
  if (error?.code === 'weak_password') return { error: WEAK_PASSWORD };
  // same_password: ya quedó la que quiere (por ejemplo, se registró dos veces con la misma). No es un link vencido.
  if (error && error.code !== 'same_password')
    return {
      error: 'El link venció. Pedí uno nuevo desde "Olvidé mi contraseña".',
    };

  // next: a dónde iba antes de que /auth/confirm lo mandara a elegir la contraseña (el link de un gimnasio, una invitación).
  redirect(safeNextPath(field(formData, 'next'), '') || homeFor(await getWorkspaces()));
}

const pushEndpointSchema = z.string().startsWith('https://').max(1000);

// El navegador ya se desuscribió (SignOutForm): acá se borra su fila para que la cuenta no le mande más avisos.
// Va antes de cerrar la sesión porque la RPC necesita saber quién es; si falla, la sesión se cierra igual.
// everywhere: sin sesión en ningún dispositivo, se borran todas las suscripciones de la cuenta, no solo la de este.
async function forgetPushSubscription(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formData?: FormData,
  everywhere = false,
) {
  const endpoint = pushEndpointSchema.safeParse(formData?.get('pushEndpoint'));
  try {
    if (everywhere) await supabase.rpc('delete_my_push_subscriptions');
    else if (endpoint.success) await supabase.rpc('delete_my_push_subscription', { p_endpoint: endpoint.data });
  } catch {
    // Sin red con la base: cerrar la sesión importa más que borrar la suscripción.
  }
}

export async function signOut(formData?: FormData): Promise<void> {
  const supabase = await createClient();
  await forgetPushSubscription(supabase, formData);
  // local: borra la cookie antes de llamar a Auth (si Auth falla igual se cierra) y no corta los otros dispositivos.
  await supabase.auth.signOut({ scope: 'local' });
  redirect('/login');
}

export async function signOutEverywhere(formData?: FormData): Promise<void> {
  const supabase = await createClient();
  await forgetPushSubscription(supabase, formData, true);
  await supabase.auth.signOut({ scope: 'global' });
  redirect('/login');
}
