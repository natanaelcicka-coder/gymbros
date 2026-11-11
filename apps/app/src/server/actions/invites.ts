'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';
import { qrDataUrl } from '@/server/qr';

export type InviteState = { error?: string; ok?: boolean; path?: string; qr?: string };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';
// Los tokens de invitación son opacos: solo se corta lo que no puede ser uno.
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);
const base = () => (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Invitación personal desde la ficha: devuelve el link /i/<token> y su QR. */
export async function createMemberInviteAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = z
    .object({ gymId: z.uuid(), memberId: z.uuid() })
    .safeParse({ gymId: field(formData, 'gymId'), memberId: field(formData, 'memberId') });
  if (!parsed.success) return { error: 'No pudimos identificar la ficha.' };

  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc('create_member_invite', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
  });
  if (error) return { error: toUserError(error).message };

  const path = `/i/${token}`;
  return { ok: true, path: `${base()}${path}`, qr: await qrDataUrl(path) };
}

/** Link y QR del gimnasio para el cartel de la pared. */
export async function createJoinLinkAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = z.object({ gymId: z.uuid() }).safeParse({ gymId: field(formData, 'gymId') });
  if (!parsed.success) return { error: 'No pudimos identificar el gimnasio.' };

  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc('create_join_link', { p_gym_id: parsed.data.gymId });
  if (error) return { error: toUserError(error).message };

  const path = `/j/${token}`;
  revalidatePath(`/panel/${field(formData, 'slug')}/solicitudes`);
  return { ok: true, path: `${base()}${path}`, qr: await qrDataUrl(path) };
}

export async function requestJoinAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const token = field(formData, 'token');
  if (!tokenSchema.safeParse(token).success) return { error: 'El link no es válido.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('request_join', {
    p_token: token,
    p_share_phone: formData.get('sharePhone') === 'on',
  });
  if (error) return { error: toUserError(error).message };

  return { ok: true };
}

export async function acceptMemberInviteAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const token = field(formData, 'token');
  if (!tokenSchema.safeParse(token).success) return { error: 'El link no es válido.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('accept_member_invite', { p_token: token });
  if (error) return { error: toUserError(error).message };

  redirect('/inicio');
}

export async function resolveJoinRequestAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      slug: z.string(),
      requestId: z.uuid(),
      action: z.enum(['approve', 'reject']),
      linkMemberId: z.uuid().or(z.literal('')),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      slug: field(formData, 'slug'),
      requestId: field(formData, 'requestId'),
      action: field(formData, 'action'),
      linkMemberId: field(formData, 'linkMemberId'),
    });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('resolve_join_request', {
    p_gym_id: parsed.data.gymId,
    p_request_id: parsed.data.requestId,
    p_action: parsed.data.action,
    p_link_member_id: parsed.data.linkMemberId || (null as unknown as string),
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/solicitudes`);
  return { ok: true };
}
