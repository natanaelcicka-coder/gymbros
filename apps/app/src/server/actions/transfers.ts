'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { cancelMemberTransferSchema, requestMemberTransferSchema, resolveMemberTransferSchema } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';

export type TransferState = {
  error?: string;
  status?: 'pending' | 'completed';
  transferId?: string;
  toGymId?: string;
  cancelledId?: string;
};

// En la ficha, estos códigos genéricos se leen mejor con el contexto del pase.
const STAFF_CONTEXT: Record<string, string> = {
  ALREADY_EXISTS: 'Ya hay un pase pendiente para este socio. Esperá a que responda en la App.',
  HAS_ACTIVE_MEMBERSHIP: 'El socio tiene un plan activo en este gimnasio. Dalo de baja antes de pasarlo.',
};
const staffError = (error: { message?: string; code?: string }) => {
  const e = toUserError(error);
  return STAFF_CONTEXT[e.code] ?? e.message;
};

const slugSchema = z.string().regex(/^[a-z0-9-]{1,60}$/);

/** Ficha del socio: pide el pase a otro gimnasio de la cadena (con App queda pendiente; sin App se hace ya). */
export async function requestTransferAction(_prev: TransferState, formData: FormData): Promise<TransferState> {
  const parsed = requestMemberTransferSchema.safeParse({
    fromGymId: field(formData, 'gymId'),
    memberId: field(formData, 'memberId'),
    toGymId: field(formData, 'toGymId'),
    staffDeclared: formData.get('staffDeclared') === 'on',
  });
  const slug = slugSchema.safeParse(field(formData, 'slug'));
  if (!parsed.success || !slug.success) return { error: 'Elegí el gimnasio de destino.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('request_member_transfer', {
    p_from_gym_id: parsed.data.fromGymId,
    p_member_id: parsed.data.memberId,
    p_to_gym_id: parsed.data.toGymId,
    p_staff_declared: parsed.data.staffDeclared,
  });
  if (error) return { error: staffError(error) };

  const result = data as unknown as { transfer_id: string; status: 'pending' | 'completed' };
  revalidatePath(`/panel/${slug.data}/socios`);
  return { status: result.status, transferId: result.transfer_id, toGymId: parsed.data.toGymId };
}

/** Ficha del socio: cancela un pase que el socio todavía no respondió. */
export async function cancelTransferAction(_prev: TransferState, formData: FormData): Promise<TransferState> {
  const parsed = cancelMemberTransferSchema.safeParse({ transferId: field(formData, 'transferId') });
  const slug = slugSchema.safeParse(field(formData, 'slug'));
  if (!parsed.success || !slug.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_member_transfer', { p_transfer_id: parsed.data.transferId });
  if (error) return { error: staffError(error) };

  revalidatePath(`/panel/${slug.data}/socios`);
  return { cancelledId: parsed.data.transferId };
}

/** El socio responde el pase desde la App. Al aceptar va al carnet del gimnasio nuevo, que queda como el activo. */
export async function resolveTransferAction(_prev: TransferState, formData: FormData): Promise<TransferState> {
  const parsed = resolveMemberTransferSchema.safeParse({
    transferId: field(formData, 'transferId'),
    accept: field(formData, 'accept') === 'true',
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('resolve_member_transfer', {
    p_transfer_id: parsed.data.transferId,
    p_accept: parsed.data.accept,
  });
  if (error) {
    const userError = toUserError(error);
    // Mismo caso que el link personal: el texto genérico le habla al staff.
    if (userError.code === 'GYM_NOT_WRITABLE') return { error: 'Ese gimnasio no está tomando cambios en este momento. Consultá en recepción.' };
    return { error: userError.message };
  }

  revalidatePath('/inicio');
  const toSlug = slugSchema.safeParse((data as unknown as { to_slug?: unknown } | null)?.to_slug);
  // /g/[slug] deja ese gimnasio como el activo (RememberActiveGym) y muestra su carnet.
  if (parsed.data.accept && toSlug.success) redirect(`/g/${toSlug.data}`);
  return {};
}
