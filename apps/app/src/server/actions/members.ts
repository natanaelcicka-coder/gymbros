'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import {
  decryptField,
  encryptField,
  encryptStaffText,
  normalizeEmail,
  protectEmail,
  protectPhone,
  rethrowConfigError,
} from '@gymbros/crypto';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';

export type Candidate = {
  gym_member_id: string;
  display_name: string;
  phone_hint: string | null;
  email_hint: string | null;
};
export type MemberFormState = { error?: string; duplicate?: Candidate[]; ok?: boolean };

const createSchema = z.object({
  gymId: z.uuid(),
  slug: z.string(),
  displayName: z.string().trim().min(1, 'Escribí el nombre.').max(120),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(254).optional(),
  allowDuplicate: z.boolean().optional(),
});

// Los tipos generados marcan los argumentos como obligatorios; la RPC acepta null para borrar el dato.
const nullable = (value: string | null) => value as unknown as string;

export async function createMemberAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = createSchema.safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    displayName: field(formData, 'displayName'),
    phone: field(formData, 'phone'),
    email: field(formData, 'email'),
    allowDuplicate: formData.get('allowDuplicate') === 'on',
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  let phone: { encrypted: string; hmac: string; hint: string } | null = null;
  let email: { encrypted: string; hmac: string; hint: string } | null = null;
  try {
    if (parsed.data.phone) phone = protectPhone(parsed.data.phone);
  } catch (error) {
    rethrowConfigError(error);
    return { error: 'Revisá el número.' };
  }
  try {
    if (parsed.data.email) {
      const normalized = normalizeEmail(parsed.data.email);
      email = protectEmail(normalized.email);
    }
  } catch (error) {
    rethrowConfigError(error);
    return { error: 'Revisá el email.' };
  }
  if (!phone && !email) return { error: 'Cargá un teléfono o un email para poder identificarlo.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_gym_member', {
    p_gym_id: parsed.data.gymId,
    p_display_name: parsed.data.displayName,
    p_phone_encrypted: nullable(phone?.encrypted ?? null),
    p_phone_hmac: nullable(phone?.hmac ?? null),
    p_phone_hint: nullable(phone?.hint ?? null),
    p_email_encrypted: nullable(email?.encrypted ?? null),
    p_email_hmac: nullable(email?.hmac ?? null),
    p_email_hint: nullable(email?.hint ?? null),
    p_allow_duplicate: parsed.data.allowDuplicate ?? false,
  });
  if (error) return { error: toUserError(error).message };

  const result = data as { status: string; gym_member_id?: string; candidates?: Candidate[] } | null;
  if (result?.status === 'duplicate') return { duplicate: result.candidates ?? [] };

  revalidatePath(`/panel/${parsed.data.slug}/socios`);
  redirect(`/panel/${parsed.data.slug}/socios/${result?.gym_member_id}`);
}

/** Devuelve el teléfono completo. La RPC ya dejó el registro de auditoría. */
export async function revealPhoneAction(gymId: string, memberId: string): Promise<{ phone?: string; error?: string }> {
  const parsed = z.object({ gymId: z.uuid(), memberId: z.uuid() }).safeParse({ gymId, memberId });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('reveal_member_contact', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
    p_kind: 'phone',
  });
  if (error) return { error: toUserError(error).message };
  try {
    return { phone: decryptField(data as string, 'phone') };
  } catch {
    return { error: 'No pudimos mostrar el teléfono.' };
  }
}

export async function archiveMemberAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), memberId: z.uuid(), reason: z.string().max(300) })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('archive_gym_member', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
    // Opcional; si viene, viaja y se guarda cifrado (D13).
    p_reason: encryptStaffText(parsed.data.reason) as unknown as string,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios`);
  return { ok: true };
}

export async function unarchiveMemberAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = z.object({ gymId: z.uuid(), slug: z.string(), memberId: z.uuid() }).safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    memberId: field(formData, 'memberId'),
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('unarchive_gym_member', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios`);
  return { ok: true };
}

/** El dueño le saca la cuenta de la app a la ficha (por ejemplo, si la vinculó alguien que no era el socio). */
export async function unlinkMemberAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), memberId: z.uuid(), reason: z.string().trim().max(300) })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      memberId: field(formData, 'memberId'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('unlink_gym_member', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
    // Opcional; si viene, viaja y se guarda cifrado (D13).
    p_reason: encryptStaffText(parsed.data.reason) as unknown as string,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios`);
  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true };
}

/** T19: la recepción verifica el teléfono con el socio presente. */
export async function verifyPhoneAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = z.object({ gymId: z.uuid(), memberId: z.uuid(), slug: z.string().optional() }).safeParse({
    gymId: field(formData, 'gymId'),
    memberId: field(formData, 'memberId'),
    slug: field(formData, 'slug'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar la ficha.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('verify_member_phone_in_person', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug ?? ''}/socios/${parsed.data.memberId}`);
  return { ok: true };
}

/** 13/12: el dueño quita la verificación en persona que hizo su gimnasio (por ejemplo, en la cuenta equivocada). */
export async function clearPhoneVerificationAction(
  _prev: MemberFormState,
  formData: FormData,
): Promise<MemberFormState> {
  const parsed = z.object({ gymId: z.uuid(), memberId: z.uuid(), slug: z.string() }).safeParse({
    gymId: field(formData, 'gymId'),
    memberId: field(formData, 'memberId'),
    slug: field(formData, 'slug'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar la ficha.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('clear_member_phone_verification', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true };
}

/** T60: el dueño corrige el número de socio (por ejemplo, para respetar el que tenía en papel). */
export async function setMemberNumberAction(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      memberId: z.uuid(),
      slug: z.string(),
      number: z.string().trim().regex(/^#?\d{1,7}$/, 'El número es entero, hasta 7 cifras.'),
      reason: z.string().trim().min(3, 'Contá en pocas palabras por qué lo cambiás.').max(300),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      memberId: field(formData, 'memberId'),
      slug: field(formData, 'slug'),
      number: field(formData, 'number'),
      reason: field(formData, 'reason'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };
  const number = Number(parsed.data.number.replace('#', ''));
  if (number < 1) return { error: 'El número empieza en 1.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_member_number', {
    p_gym_id: parsed.data.gymId,
    p_member_id: parsed.data.memberId,
    p_number: number,
    // Texto libre del staff: viaja y se guarda cifrado (D13).
    p_reason: encryptField(parsed.data.reason, 'staff_text'),
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/socios/${parsed.data.memberId}`);
  return { ok: true };
}
