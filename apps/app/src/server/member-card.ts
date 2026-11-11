import 'server-only';
import type { MemberCardData } from '@/components/member-card';
import { gymLogoUrl } from '@/lib/gym-logo';
import { createClient } from '@/lib/supabase/server';
import { signAvatarUrls } from '@/server/avatars';

type CardRow = Omit<MemberCardData, 'logo_url' | 'avatar_url'> & { logo_path: string | null; avatar_path: string | null };

/** Carnet del socio en un gimnasio (T63). Si no es socio ahí, devuelve null. */
export async function getMyMemberCard(gymId: string): Promise<MemberCardData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_my_member_card', { p_gym_id: gymId });
  if (error || !data) return null;
  const row = data as unknown as CardRow;
  const avatars = row.avatar_path ? await signAvatarUrls(supabase, [row.avatar_path]) : new Map<string, string>();
  const { logo_path, avatar_path, ...rest } = row;
  return {
    ...rest,
    logo_url: gymLogoUrl(logo_path),
    avatar_url: avatar_path ? (avatars.get(avatar_path) ?? null) : null,
  };
}
