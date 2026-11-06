'use server';

import { redirect } from 'next/navigation';
import { homeFor, onboardingSchema } from '@gymbros/core';
import { protectPhone } from '@gymbros/crypto';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';
import { getWorkspaces } from '@/server/workspaces';

export type OnboardingState = { error?: string; field?: 'displayName' | 'phone' };

// Las versiones de los textos legales se guardan con la aceptación (07: las define el dueño).
const TERMS_VERSION = process.env.TERMS_VERSION ?? '2026-11-01';
const PRIVACY_VERSION = process.env.PRIVACY_VERSION ?? '2026-11-01';

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

export async function completeOnboarding(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = onboardingSchema.safeParse({
    displayName: field(formData, 'displayName'),
    phone: field(formData, 'phone'),
    adult: formData.get('adult') === 'on',
    acceptTerms: formData.get('acceptTerms') === 'on',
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
  } catch {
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

  redirect(homeFor(await getWorkspaces()));
}
