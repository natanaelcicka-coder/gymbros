import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Corto a propósito: la URL no sirve para compartir la foto fuera de la app.
const TTL_SECONDS = 600;

/**
 * URLs firmadas de fotos de perfil, con la sesión de quien mira: la política de Storage
 * (avatars_select_self_or_staff) decide si puede verla. Si no puede, esa foto no aparece.
 */
export async function signAvatarUrls(supabase: Supabase, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { data } = await supabase.storage.from('avatars').createSignedUrls(unique, TTL_SECONDS);
  return new Map(
    (data ?? []).flatMap((item) => (item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [])),
  );
}

/** Fotos de varios socios de un gimnasio (para la ficha y los últimos ingresos). Clave: gym_member_id. */
export async function memberAvatarUrls(
  supabase: Supabase,
  gymId: string,
  memberIds: string[],
): Promise<Map<string, string>> {
  if (memberIds.length === 0) return new Map();
  const { data } = await supabase.rpc('gym_member_avatars', { p_gym_id: gymId, p_member_ids: memberIds.slice(0, 100) });
  const byMember = (data as Record<string, string> | null) ?? {};
  const signed = await signAvatarUrls(supabase, Object.values(byMember));
  return new Map(
    Object.entries(byMember).flatMap(([memberId, path]) => {
      const url = signed.get(path);
      return url ? [[memberId, url] as const] : [];
    }),
  );
}
