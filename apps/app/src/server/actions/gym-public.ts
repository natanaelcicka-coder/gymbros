'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { inspectJpeg, JpegRejected, stripJpegMetadata } from '@/lib/jpeg';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';

export type PublicState = { error?: string; ok?: string };

/** T62: el dueño cambia el @usuario. La dirección del panel cambia con él: se redirige a la nueva. */
export async function setHandleAction(_prev: PublicState, formData: FormData): Promise<PublicState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      handle: z
        .string()
        .trim()
        .transform((value) => value.replace(/^@/, '').toLowerCase())
        .pipe(
          z
            .string()
            .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Usá de 3 a 40 letras, números o guiones (sin espacios).'),
        ),
    })
    .safeParse({ gymId: field(formData, 'gymId'), handle: field(formData, 'handle') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá el @usuario.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('set_gym_handle', {
    p_gym_id: parsed.data.gymId,
    p_handle: parsed.data.handle,
  });
  if (error) return { error: toUserError(error).message };

  redirect(`/panel/${data as unknown as string}/configuracion?tab=publico`);
}

export async function updatePublicProfileAction(_prev: PublicState, formData: FormData): Promise<PublicState> {
  const parsed = z
    .object({ gymId: z.uuid(), slug: z.string(), city: z.string().trim().max(60) })
    .safeParse({ gymId: field(formData, 'gymId'), slug: field(formData, 'slug'), city: field(formData, 'city') });
  if (!parsed.success) return { error: 'Revisá los datos.' };
  if (parsed.data.city && parsed.data.city.length < 2) return { error: 'La ciudad necesita al menos 2 letras.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_gym_public_profile', {
    p_gym_id: parsed.data.gymId,
    p_city: (parsed.data.city || null) as unknown as string,
    p_listed: formData.get('listed') === 'on',
    p_join_from_search: formData.get('joinFromSearch') === 'on',
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath(`/panel/${parsed.data.slug}/configuracion`);
  return { ok: 'Guardado.' };
}

const LOGO_REJECTED: Record<JpegRejected['reason'], string> = {
  not_jpeg: 'El logo tiene que ser una imagen.',
  metadata: 'La imagen trae datos ocultos. Volvé a elegirla desde acá.',
  corrupt: 'No pudimos leer la imagen. Probá con otra.',
  too_big: 'La imagen es muy pesada. Volvé a elegirla desde acá.',
  dimensions: 'La imagen es muy grande. Volvé a elegirla desde acá.',
};

/** Si no borró, queda registrado (la ruta son solo UUIDs) y el guardado sigue: el logo nuevo ya está puesto. */
async function removeLogoFile(supabase: Awaited<ReturnType<typeof createClient>>, path: string) {
  const { data, error } = await supabase.storage.from('gym-logos').remove([path]);
  // Storage no da error si la sesión no puede leer el archivo: devuelve 0 borrados (auditoría 4, A1).
  if (error || !data?.length) console.error('gym-logos: no se pudo borrar el logo', path);
}

/** Logo del gimnasio: bucket público "gym-logos/{gym_id}/{uuid}.jpg". Misma validación que la foto de perfil. */
export async function uploadLogoAction(_prev: PublicState, formData: FormData): Promise<PublicState> {
  const parsed = z.object({ gymId: z.uuid(), slug: z.string() }).safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
  });
  const file = formData.get('logo');
  if (!parsed.success || !(file instanceof File) || file.size === 0) return { error: 'Elegí una imagen.' };

  let bytes: Uint8Array;
  try {
    bytes = stripJpegMetadata(new Uint8Array(await file.arrayBuffer())); // igual que la foto de perfil
    inspectJpeg(bytes);
  } catch (error) {
    if (error instanceof JpegRejected) return { error: LOGO_REJECTED[error.reason] };
    throw error;
  }

  const supabase = await createClient();
  const path = `${parsed.data.gymId}/${randomUUID()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from('gym-logos')
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (uploadError) return { error: 'No pudimos guardar el logo. Probá de nuevo.' };

  const { data: previous, error } = await supabase.rpc('set_gym_logo', { p_gym_id: parsed.data.gymId, p_path: path });
  if (error) {
    await removeLogoFile(supabase, path);
    return { error: toUserError(error).message };
  }
  if (previous) await removeLogoFile(supabase, previous as unknown as string);

  revalidatePath(`/panel/${parsed.data.slug}/configuracion`);
  return { ok: 'Logo guardado.' };
}

export async function removeLogoAction(_prev: PublicState, formData: FormData): Promise<PublicState> {
  const parsed = z.object({ gymId: z.uuid(), slug: z.string() }).safeParse({
    gymId: field(formData, 'gymId'),
    slug: field(formData, 'slug'),
  });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { data: previous, error } = await supabase.rpc('set_gym_logo', {
    p_gym_id: parsed.data.gymId,
    p_path: null as unknown as string,
  });
  if (error) return { error: toUserError(error).message };
  if (previous) await removeLogoFile(supabase, previous as unknown as string);

  revalidatePath(`/panel/${parsed.data.slug}/configuracion`);
  return { ok: 'Logo quitado.' };
}

/** Deportista: pide unirse a un gimnasio encontrado en el buscador. Lo aprueba el gimnasio en /solicitudes. */
export async function requestJoinByHandleAction(_prev: PublicState, formData: FormData): Promise<PublicState> {
  const parsed = z
    .object({ slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/) })
    .safeParse({ slug: field(formData, 'slug') });
  if (!parsed.success) return { error: 'No encontramos ese gimnasio.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('request_join_by_handle', {
    p_slug: parsed.data.slug,
    p_share_phone: formData.get('sharePhone') === 'on',
  });
  if (error) return { error: toUserError(error).message };
  return { ok: 'Listo. El gimnasio va a revisar tu pedido y te avisamos cuando te acepten.' };
}
