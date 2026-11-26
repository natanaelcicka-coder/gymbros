'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createServerClient } from '@supabase/ssr';
import { homeFor, onboardingSchema, preferencesSchema, safeNextPath } from '@gymbros/core';
import { protectPhone, rethrowConfigError } from '@gymbros/crypto';
import type { Database } from '@gymbros/db';
import { field } from '@/lib/form';
import { createClient, getClaims } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';
import { PRIVACY_VERSION, TERMS_VERSION, acceptedAtSignup } from '@/lib/legal';
import { getWorkspaces } from '@/server/workspaces';

export type OnboardingState = { error?: string; field?: 'displayName' | 'phone' };

export async function completeOnboarding(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  // Con la cuenta completa, el teléfono se cambia en /perfil, que pide la contraseña.
  const workspace = await getWorkspaces();
  if (workspace?.has_profile && workspace.has_phone)
    redirect(safeNextPath(field(formData, 'next'), '') || homeFor(workspace));

  const parsed = onboardingSchema.safeParse({
    displayName: field(formData, 'displayName'),
    phone: field(formData, 'phone'),
    adult: formData.get('adult') === 'on',
    // Quien ya aceptó estas versiones al crear la cuenta no vuelve a tildar la casilla.
    acceptTerms: formData.get('acceptTerms') === 'on' || acceptedAtSignup((await getClaims())?.user_metadata),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      error: issue?.message ?? 'Revisá los datos.',
      field: issue?.path[0] === 'phone' ? 'phone' : 'displayName',
    };
  }

  let phone: { encrypted: string; hmac: string; hint: string };
  try {
    phone = protectPhone(parsed.data.phone);
  } catch (error) {
    rethrowConfigError(error);
    return { error: 'Revisá el número.', field: 'phone' };
  }

  const supabase = await createClient();

  const profile = await supabase.rpc('upsert_my_profile', {
    p_display_name: parsed.data.displayName,
    p_adult_declared: true,
    p_terms_version: TERMS_VERSION,
    p_privacy_version: PRIVACY_VERSION,
  });
  if (profile.error) return { error: toUserError(profile.error).message };

  // En la base queda el cifrado, el HMAC y los últimos 4: nunca el teléfono en claro.
  const contact = await supabase.rpc('set_my_phone', {
    p_encrypted: phone.encrypted,
    p_hmac: phone.hmac,
    p_hint: phone.hint,
  });
  if (contact.error) return { error: toUserError(contact.error).message, field: 'phone' };

  // El dueño que viene de "Soy dueño" sigue a crear su gimnasio; el resto, a su inicio.
  const next = safeNextPath(field(formData, 'next'), '');
  redirect(next || homeFor(await getWorkspaces()));
}

// ---------------------------------------------------------------------------
// T19 · Perfil: nombre, teléfono con reautenticación, preferencias y push
// ---------------------------------------------------------------------------

export type ProfileState = { error?: string; ok?: boolean };

export async function updateNameAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const name = field(formData, 'displayName').trim();
  if (!name || name.length > 80) return { error: 'Poné un nombre de hasta 80 caracteres.' };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const email = typeof claims?.claims?.email === 'string' ? claims.claims.email : null;
  if (!email) return { error: 'Volvé a entrar y probá de nuevo.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('terms_version, privacy_version')
    .eq('user_id', claims!.claims.sub)
    .single();
  const { error } = await supabase.rpc('upsert_my_profile', {
    p_display_name: name,
    p_adult_declared: true,
    p_terms_version: profile?.terms_version ?? TERMS_VERSION,
    p_privacy_version: profile?.privacy_version ?? PRIVACY_VERSION,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/perfil');
  return { ok: true };
}

/** Cambiar el teléfono pide la contraseña: es el dato con el que el gimnasio te contacta. */
export async function changePhoneAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const password = field(formData, 'password');
  let phone: { encrypted: string; hmac: string; hint: string };
  try {
    phone = protectPhone(field(formData, 'phone'));
  } catch (error) {
    rethrowConfigError(error);
    return { error: 'Revisá el número.' };
  }
  if (!password) return { error: 'Escribí tu contraseña para cambiarlo.' };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const email = typeof claims?.claims?.email === 'string' ? claims.claims.email : null;
  if (!email) return { error: 'Volvé a entrar y probá de nuevo.' };

  // Cliente aparte sin cookies: entrar con el de la sesión la reemplaza por una sin 2FA (aal1) y el panel te saca.
  const verifier = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookies: { getAll: () => [], setAll: () => {} } },
  );
  const reauth = await verifier.auth.signInWithPassword({ email, password });
  if (reauth.error) return { error: 'La contraseña no es correcta.' };

  // Al cambiarlo se pierde la verificación: la hace la recepción en persona.
  // Va con la sesión que acaba de poner la contraseña: la base no deja cambiarlo con una sesión cualquiera (20261209050005).
  const { error } = await verifier.rpc('set_my_phone', {
    p_encrypted: phone.encrypted,
    p_hmac: phone.hmac,
    p_hint: phone.hint,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/perfil');
  return { ok: true };
}

export async function savePreferencesAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const parsed = preferencesSchema.safeParse({
    email: formData.get('emailEnabled') === 'on',
    push: formData.get('pushEnabled') === 'on',
    motivation: formData.get('motivationEnabled') === 'on',
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_notification_preferences', {
    p_email_enabled: parsed.data.email,
    p_push_enabled: parsed.data.push,
    p_motivation_enabled: parsed.data.motivation,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/perfil');
  return { ok: true };
}

export async function savePushSubscriptionAction(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<ProfileState> {
  const parsed = z
    .object({
      // Solo servicios de push reales: el worker hace un POST a esta URL desde el servidor (SSRF).
      endpoint: z
        .url()
        .max(1000)
        .regex(
          /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)\//,
        ),
      p256dh: z.string().min(20).max(200),
      auth: z.string().min(8).max(100),
    })
    .safeParse(input);
  if (!parsed.success) return { error: 'No pudimos guardar los avisos en este dispositivo.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.p256dh,
    p_auth: parsed.data.auth,
  });
  if (error) return { error: toUserError(error).message };

  return { ok: true };
}
