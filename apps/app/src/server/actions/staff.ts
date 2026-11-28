'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeEmail } from '@gymbros/crypto';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';
import { sendTemplateEmail } from '@/server/email';

export type StaffState = { error?: string; ok?: boolean; invitePath?: string; inviteEmail?: string };

const inviteSchema = z.object({
  gymId: z.uuid(),
  slug: z.string(),
  email: z.string().trim().max(254),
  role: z.enum(['owner', 'reception', 'trainer']),
});

// invite_staff arma el token con dos UUID sin guiones: 64 caracteres hex.
const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/);
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

export async function inviteStaffAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = inviteSchema.safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    email: field(formData, 'email'),
    role: field(formData, 'role'),
  });
  if (!parsed.success) return { error: 'Revisá el email y el rol.' };

  let contact: { email: string; hint: string };
  try {
    contact = normalizeEmail(parsed.data.email);
  } catch {
    return { error: 'Revisá el email.' };
  }

  const supabase = await createClient();
  const gym = await supabase.from('gyms').select('name').eq('id', parsed.data.gymId).single();
  const { data: token, error } = await supabase.rpc('invite_staff', {
    p_gym_id: parsed.data.gymId,
    p_email_sha256: sha256(contact.email),
    p_email_hint: contact.hint,
    p_role: parsed.data.role,
  });
  if (error) return { error: toUserError(error).message };

  const path = `/equipo/aceptar/${token}`;
  const sent = await sendTemplateEmail(
    'staff_invite.v1',
    { gym_name: gym.data?.name ?? 'tu gimnasio', path },
    contact.email,
  );

  revalidatePath(`/panel/${parsed.data.slug}/equipo`);
  // Sin proveedor de email (local): el link se muestra en pantalla y se copia a mano.
  return sent.sent ? { ok: true } : { ok: true, invitePath: path, inviteEmail: contact.hint };
}

export async function acceptInviteAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const token = tokenSchema.safeParse(field(formData, 'token'));
  if (!token.success) return { error: 'El link no es válido.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_staff_invite', { p_token: token.data });
  if (error) {
    const userError = toUserError(error);
    // El genérico («Podés ver los datos…») es para el equipo; quien acepta todavía no entró y no ve nada.
    if (userError.code === 'GYM_NOT_WRITABLE') return { error: 'Ese gimnasio no está tomando cambios en este momento. Consultá con quien te invitó.' };
    return { error: userError.message };
  }

  const slug = (data as { slug?: string } | null)?.slug;
  redirect(slug ? `/panel/${slug}/equipo` : '/panel');
}

export async function revokeInviteAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = z.object({ gymId: z.uuid(), slug: z.string(), inviteId: z.uuid() }).safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
    inviteId: field(formData, 'inviteId'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar la invitación.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_staff_invite', {
    p_gym_id: parsed.data.gymId,
    p_invite_id: parsed.data.inviteId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/equipo`);
  return { ok: true };
}

export async function changeRoleAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), staffId: z.uuid(), role: z.enum(['owner', 'reception', 'trainer']) })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      staffId: field(formData, 'staffId'),
      role: field(formData, 'role'),
    });
  if (!parsed.success) return { error: 'Revisá el rol.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('change_staff_role', {
    p_gym_id: parsed.data.gymId,
    p_staff_id: parsed.data.staffId,
    p_role: parsed.data.role,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/equipo`);
  return { ok: true };
}

export async function revokeStaffAction(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), staffId: z.uuid() })
    .safeParse({ gymId: field(formData, 'gymId'), slug: field(formData, 'slug'), staffId: field(formData, 'staffId') });
  if (!parsed.success) return { error: 'No pudimos identificar a la persona.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_staff', {
    p_gym_id: parsed.data.gymId,
    p_staff_id: parsed.data.staffId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/equipo`);
  return { ok: true };
}
