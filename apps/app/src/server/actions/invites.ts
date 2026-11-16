'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';
import { appUrl, inviteShareText, whatsappShareUrl } from '@/lib/share';
import { qrDataUrl } from '@/server/qr';

export type InviteState = {
  error?: string;
  ok?: boolean;
  path?: string;
  qr?: string;
  whatsapp?: string;
  emailed?: boolean;
};

// Los tokens de invitación son opacos: solo se corta lo que no puede ser uno.
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

/** Invitación personal desde la ficha: link /i/<token>, QR y WhatsApp. Si la ficha tiene email, la RPC lo encola. */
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

  const [gym, member] = await Promise.all([
    supabase.from('gyms').select('name').eq('id', parsed.data.gymId).maybeSingle(),
    // Las pistas de contacto no se leen de la tabla (hallazgo 21): salen de la RPC, que mira el rol.
    supabase.rpc('get_gym_member', { p_gym_id: parsed.data.gymId, p_member_id: parsed.data.memberId }),
  ]);
  const path = `/i/${token}`;
  const url = appUrl(path);
  return {
    ok: true,
    path: url,
    qr: await qrDataUrl(path),
    whatsapp: whatsappShareUrl(inviteShareText(gym.data?.name ?? 'Tu gimnasio', url)),
    emailed: Boolean((member.data as { email_hint?: string | null } | null)?.email_hint),
  };
}

/** Genera (o regenera) el QR del gimnasio. La página de Sumar socios lo vuelve a leer con get_join_link. */
export async function createJoinLinkAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string().regex(/^[a-z0-9-]{3,40}$/) })
    .safeParse({ gymId: field(formData, 'gymId'), slug: field(formData, 'slug') });
  if (!parsed.success) return { error: 'No pudimos identificar el gimnasio.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_join_link', { p_gym_id: parsed.data.gymId });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/sumar-socios`);
  return { ok: true };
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
  if (error) {
    const userError = toUserError(error);
    // El texto genérico es para el staff («Podés ver los datos…»); el socio solo necesita saber a quién preguntar.
    if (userError.code === 'GYM_NOT_WRITABLE') return { error: 'Ese gimnasio no está tomando cambios en este momento. Consultá en recepción.' };
    return { error: userError.message };
  }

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
