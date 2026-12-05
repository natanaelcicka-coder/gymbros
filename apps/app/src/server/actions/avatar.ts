'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { inspectJpeg, JpegRejected, stripJpegMetadata } from '@/lib/jpeg';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type AvatarState = { error?: string; ok?: string };

const REJECTED: Record<JpegRejected['reason'], string> = {
  not_jpeg: 'La foto tiene que ser una imagen. Probá con otra.',
  metadata: 'La foto trae datos ocultos (por ejemplo, la ubicación). Volvé a elegirla desde acá.',
  corrupt: 'No pudimos leer la foto. Probá con otra.',
  too_big: 'La foto es muy pesada. Volvé a elegirla desde acá.',
  dimensions: 'La foto es muy grande. Volvé a elegirla desde acá.',
};

/**
 * T61: guarda la foto de perfil. El navegador la recorta y la re-codifica; acá se le sacan los metadatos y se
 * valida, porque ese paso se puede saltear. Ruta: avatars/{user_id}/{uuid}.jpg (la política exige su carpeta).
 */
export async function uploadAvatarAction(_prev: AvatarState, formData: FormData): Promise<AvatarState> {
  const file = formData.get('photo');
  if (!(file instanceof File) || file.size === 0) return { error: 'Elegí una foto.' };

  let bytes: Uint8Array;
  try {
    // Se limpia siempre en el servidor: el canvas de Safari agrega su propio EXIF y el navegador se puede saltear.
    bytes = stripJpegMetadata(new Uint8Array(await file.arrayBuffer()));
    inspectJpeg(bytes);
  } catch (error) {
    if (error instanceof JpegRejected) return { error: REJECTED[error.reason] };
    throw error;
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { error: 'Iniciá sesión de nuevo.' };

  const path = `${userId}/${randomUUID()}.jpg`;
  const save = () => supabase.storage.from('avatars').upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  let { error: uploadError } = await save();
  // Cortes de red seguidos dejan fotos sueltas y la carpeta llega al tope de 3 (STORAGE_FOLDER_FULL): sin esto
  // no se podía volver a subir nunca. Se borran las que no son la foto actual y se prueba una vez más.
  if (uploadError && (await removeStrayAvatars(supabase, userId))) ({ error: uploadError } = await save());
  if (uploadError) return { error: 'No pudimos guardar la foto. Probá de nuevo.' };

  const { data: previous, error } = await supabase.rpc('set_my_avatar', { p_path: path });
  if (error) {
    // A propósito distinto del apto, que no borra si la respuesta se perdió: acá un archivo suelto cuenta para el
    // tope de 3 de la carpeta y nada lo limpia. En el peor caso la foto no se ve hasta que la vuelve a subir.
    // Si la base llegó a guardar, la foto anterior queda suelta: la limpia removeStrayAvatars en la próxima subida.
    await supabase.storage.from('avatars').remove([path]);
    return { error: toUserError(error).message };
  }
  // La foto anterior no queda guardada: se borra apenas se reemplaza.
  if (previous) await supabase.storage.from('avatars').remove([previous as unknown as string]);

  revalidatePath('/perfil');
  return { ok: 'Foto guardada.' };
}

/** Borra de la carpeta del usuario las fotos que no son la de su perfil. Devuelve si borró alguna. */
async function removeStrayAvatars(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const [files, profile] = await Promise.all([
    supabase.storage.from('avatars').list(userId),
    supabase.from('profiles').select('avatar_path').eq('user_id', userId).maybeSingle(),
  ]);
  // Sin saber cuál es la foto actual no se borra nada: podría ser esa.
  if (files.error || profile.error) return false;
  const current = profile.data?.avatar_path ?? null;
  const stray = (files.data ?? []).map((file) => `${userId}/${file.name}`).filter((name) => name !== current);
  if (!stray.length) return false;
  const { error } = await supabase.storage.from('avatars').remove(stray);
  return !error;
}

export async function removeAvatarAction(_prev: AvatarState): Promise<AvatarState> {
  const supabase = await createClient();
  const { data: previous, error } = await supabase.rpc('clear_my_avatar');
  if (error) return { error: toUserError(error).message };
  if (previous) await supabase.storage.from('avatars').remove([previous as unknown as string]);

  revalidatePath('/perfil');
  return { ok: 'Foto quitada.' };
}
