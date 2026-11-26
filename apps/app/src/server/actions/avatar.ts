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
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (uploadError) return { error: 'No pudimos guardar la foto. Probá de nuevo.' };

  const { data: previous, error } = await supabase.rpc('set_my_avatar', { p_path: path });
  if (error) {
    // A propósito distinto del apto, que no borra si la respuesta se perdió: acá un archivo suelto cuenta para el
    // tope de 3 de la carpeta y nada lo limpia. En el peor caso la foto no se ve hasta que la vuelve a subir.
    // atajo: si la base llegó a guardar, la foto anterior queda suelta; dos veces así llenan la carpeta. Limpiarla al subir si pasa.
    await supabase.storage.from('avatars').remove([path]);
    return { error: toUserError(error).message };
  }
  // La foto anterior no queda guardada: se borra apenas se reemplaza.
  if (previous) await supabase.storage.from('avatars').remove([previous as unknown as string]);

  revalidatePath('/perfil');
  return { ok: 'Foto guardada.' };
}

export async function removeAvatarAction(_prev: AvatarState): Promise<AvatarState> {
  const supabase = await createClient();
  const { data: previous, error } = await supabase.rpc('clear_my_avatar');
  if (error) return { error: toUserError(error).message };
  if (previous) await supabase.storage.from('avatars').remove([previous as unknown as string]);

  revalidatePath('/perfil');
  return { ok: 'Foto quitada.' };
}
