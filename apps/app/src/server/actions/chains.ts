'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import {
  chainGymSchema,
  chainIdSchema,
  chainInviteIdSchema,
  chainShareLevelSchema,
  chainStaffAccessSchema,
  createChainSchema,
  inviteChainStaffSchema,
  inviteGymToChainSchema,
  leaveChainSchema,
  renameChainSchema,
  resolveChainGymInviteSchema,
  revokeChainStaffSchema,
} from '@gymbros/core';
import { normalizeEmail } from '@gymbros/crypto';
import { toUserError } from '@/lib/errors';
import { field } from '@/lib/form';
import { createClient } from '@/lib/supabase/server';
import { sendTemplateEmail } from '@/server/email';

export type ChainState = { error?: string; ok?: boolean; message?: string; invitePath?: string; inviteEmail?: string };

// invite_chain_staff arma el token como invite_staff: 64 caracteres hex.
const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/);
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

// La pantalla del gimnasio y el panel de la cadena muestran lo mismo desde dos lados.
function refresh() {
  revalidatePath('/panel/[slug]/cadena', 'page');
  revalidatePath('/cadena/[id]', 'layout');
  revalidatePath('/panel', 'page');
}

// "Ya existe." no dice qué: en cada formulario se cuenta qué es lo que ya está.
const already = (error: { message?: string; code?: string }, text: string) => {
  const e = toUserError(error);
  return e.code === 'ALREADY_EXISTS' ? text : e.message;
};

/** Acceso por sede: "all" o "some" + los gimnasios marcados. */
function access(formData: FormData) {
  return {
    role: field(formData, 'role'),
    allGyms: field(formData, 'access') === 'all',
    gymIds: formData.getAll('gymIds').filter((v): v is string => typeof v === 'string'),
  };
}

export async function createChainAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = createChainSchema.safeParse({ gymId: field(formData, 'gymId'), name: field(formData, 'name') });
  if (!parsed.success) return { error: 'Poné un nombre de hasta 80 letras.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_chain', { p_gym_id: parsed.data.gymId, p_name: parsed.data.name });
  if (error) return { error: toUserError(error).message };

  refresh();
  redirect(`/cadena/${data}`);
}

export async function renameChainAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = renameChainSchema.safeParse({ chainId: field(formData, 'chainId'), name: field(formData, 'name') });
  if (!parsed.success) return { error: 'Poné un nombre de hasta 80 letras.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('rename_chain', { p_chain_id: parsed.data.chainId, p_name: parsed.data.name });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true, message: 'Guardamos el nombre.' };
}

export async function closeChainAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainIdSchema.safeParse({ chainId: field(formData, 'chainId') });
  if (!parsed.success) return { error: 'No pudimos identificar la cadena.' };
  if (field(formData, 'confirm') !== 'on') return { error: 'Marcá la casilla para confirmar.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('close_chain', { p_chain_id: parsed.data.chainId });
  if (error) return { error: toUserError(error).message };

  refresh();
  redirect('/panel');
}

export async function addOwnGymAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainGymSchema.safeParse({ chainId: field(formData, 'chainId'), gymId: field(formData, 'gymId') });
  if (!parsed.success) return { error: 'Elegí un gimnasio.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('add_own_gym_to_chain', {
    p_chain_id: parsed.data.chainId,
    p_gym_id: parsed.data.gymId,
  });
  if (error) return { error: already(error, 'Ese gimnasio ya está en la cadena.') };

  refresh();
  return { ok: true, message: 'Sumamos el gimnasio a la cadena.' };
}

export async function inviteGymAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = inviteGymToChainSchema.safeParse({
    chainId: field(formData, 'chainId'),
    slug: field(formData, 'slug'),
  });
  if (!parsed.success) return { error: 'Revisá el @usuario del gimnasio.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('invite_gym_to_chain', {
    p_chain_id: parsed.data.chainId,
    p_slug: parsed.data.slug,
  });
  if (error) return { error: already(error, 'Ese gimnasio ya está en tu cadena.') };
  const result = data as { gym_name?: string; error?: string } | null;
  // Lo del invitado vuelve como {error} (no como excepción) para que el intento cuente en el tope por hora.
  if (result?.error) return { error: toUserError({ code: 'P0001', message: result.error }).message };

  refresh();
  const gymName = result?.gym_name ?? 'el gimnasio';
  return {
    ok: true,
    message: `Invitamos a ${gymName}. Su dueño la ve en "Cadena", en el panel de su gimnasio, y elige qué comparte.`,
  };
}

export async function removeGymAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainGymSchema.safeParse({ chainId: field(formData, 'chainId'), gymId: field(formData, 'gymId') });
  if (!parsed.success) return { error: 'No pudimos identificar el gimnasio.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_gym_from_chain', {
    p_chain_id: parsed.data.chainId,
    p_gym_id: parsed.data.gymId,
  });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true };
}

/** El dueño del gimnasio invitado acepta (eligiendo qué comparte) o rechaza. */
export async function resolveGymInviteAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = resolveChainGymInviteSchema.safeParse({
    inviteId: field(formData, 'inviteId'),
    accept: field(formData, 'decision') === 'accept',
    shareLevel: field(formData, 'shareLevel') || undefined,
  });
  if (!parsed.success) return { error: 'Elegí qué le vas a mostrar a la cadena.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('resolve_chain_gym_invite', {
    p_invite_id: parsed.data.inviteId,
    p_accept: parsed.data.accept,
    p_share_level: parsed.data.shareLevel,
  });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true };
}

export async function setShareLevelAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainShareLevelSchema.safeParse({
    gymId: field(formData, 'gymId'),
    shareLevel: field(formData, 'shareLevel'),
  });
  if (!parsed.success) return { error: 'Elegí qué le mostrás a la cadena.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_chain_share_level', {
    p_gym_id: parsed.data.gymId,
    p_share_level: parsed.data.shareLevel,
  });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true, message: 'Guardamos qué compartís.' };
}

export async function leaveChainAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = leaveChainSchema.safeParse({ gymId: field(formData, 'gymId') });
  if (!parsed.success) return { error: 'No pudimos identificar el gimnasio.' };
  if (field(formData, 'confirm') !== 'on') return { error: 'Marcá la casilla para confirmar.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('leave_chain', { p_gym_id: parsed.data.gymId });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true };
}

export async function inviteChainStaffAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = inviteChainStaffSchema.safeParse({
    chainId: field(formData, 'chainId'),
    email: field(formData, 'email'),
    ...access(formData),
  });
  if (!parsed.success) {
    return parsed.error.issues.some((i) => i.path[0] === 'gymIds')
      ? { error: 'Elegí al menos un gimnasio, o dale acceso a todos.' }
      : { error: 'Revisá el email y el rol.' };
  }

  let contact: { email: string; hint: string };
  try {
    contact = normalizeEmail(parsed.data.email);
  } catch {
    return { error: 'Revisá el email.' };
  }

  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc('invite_chain_staff', {
    p_chain_id: parsed.data.chainId,
    p_email_sha256: sha256(contact.email),
    p_email_hint: contact.hint,
    p_role: parsed.data.role,
    p_all_gyms: parsed.data.allGyms,
    p_gym_ids: parsed.data.allGyms ? undefined : parsed.data.gymIds,
  });
  if (error) return { error: already(error, 'Esa persona ya es del equipo de la cadena.') };

  // El nombre de la cadena para el email; si no llega, el email sigue sirviendo.
  const chain = await supabase.rpc('get_chain', { p_chain_id: parsed.data.chainId });
  const chainName = (chain.data as { name?: string } | null)?.name;
  const path = `/cadena/aceptar/${token}`;
  const sent = await sendTemplateEmail(
    'staff_invite.v1',
    { gym_name: chainName ? `la cadena ${chainName}` : 'una cadena de gimnasios', path },
    contact.email,
  );

  refresh();
  // Sin proveedor de email (local): el link se muestra en pantalla y se copia a mano.
  return sent.sent ? { ok: true } : { ok: true, invitePath: path, inviteEmail: contact.hint };
}

export async function acceptChainStaffInviteAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const token = tokenSchema.safeParse(field(formData, 'token'));
  if (!token.success) return { error: 'El link no es válido.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_chain_staff_invite', { p_token: token.data });
  if (error) {
    const userError = toUserError(error);
    // La RPC frena por el gimnasio titular de la cadena, y quien acepta todavía no ve ningún dato.
    if (userError.code === 'GYM_NOT_WRITABLE') return { error: 'El gimnasio titular de esa cadena no está tomando cambios en este momento. Consultá con quien te invitó.' };
    return { error: userError.message };
  }

  const chainId = (data as { chain_id?: string } | null)?.chain_id;
  redirect(chainId ? `/cadena/${chainId}` : '/panel');
}

export async function revokeChainStaffAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = revokeChainStaffSchema.safeParse({
    chainId: field(formData, 'chainId'),
    userId: field(formData, 'userId'),
  });
  if (!parsed.success) return { error: 'No pudimos identificar a la persona.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_chain_staff', {
    p_chain_id: parsed.data.chainId,
    p_user_id: parsed.data.userId,
  });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true };
}

export async function setChainStaffAccessAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainStaffAccessSchema.safeParse({
    chainId: field(formData, 'chainId'),
    userId: field(formData, 'userId'),
    ...access(formData),
  });
  if (!parsed.success) {
    return parsed.error.issues.some((i) => i.path[0] === 'gymIds')
      ? { error: 'Elegí al menos un gimnasio, o dale acceso a todos.' }
      : { error: 'Revisá el rol.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_chain_staff_access', {
    p_chain_id: parsed.data.chainId,
    p_user_id: parsed.data.userId,
    p_role: parsed.data.role,
    p_all_gyms: parsed.data.allGyms,
    p_gym_ids: parsed.data.allGyms ? undefined : parsed.data.gymIds,
  });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true, message: 'Guardamos el acceso.' };
}

/** El titular anula una invitación a una persona que todavía no la aceptó. */
export async function revokeChainStaffInviteAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainInviteIdSchema.safeParse({ inviteId: field(formData, 'inviteId') });
  if (!parsed.success) return { error: 'No pudimos identificar la invitación.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_chain_staff_invite', { p_invite_id: parsed.data.inviteId });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true, message: 'Anulamos la invitación.' };
}

/** El titular o un dueño de la cadena anula la invitación a un gimnasio que todavía no respondió. */
export async function cancelChainGymInviteAction(_prev: ChainState, formData: FormData): Promise<ChainState> {
  const parsed = chainInviteIdSchema.safeParse({ inviteId: field(formData, 'inviteId') });
  if (!parsed.success) return { error: 'No pudimos identificar la invitación.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_chain_gym_invite', { p_invite_id: parsed.data.inviteId });
  if (error) return { error: toUserError(error).message };

  refresh();
  return { ok: true, message: 'Anulamos la invitación.' };
}
