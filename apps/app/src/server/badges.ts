import 'server-only';
import { parseBadges, type BadgeRow, type EarnedBadge } from '@/lib/badges';
import { createClient } from '@/lib/supabase/server';

/** Insignias del socio en un gimnasio. Si la lectura falla, null: Inicio se muestra igual, sin la sección. */
export async function getMyBadges(gymId: string): Promise<{ badges: BadgeRow[]; unseen: EarnedBadge[] } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_badges', { p_gym_id: gymId });
  if (error || !data) return null;
  return parseBadges(data);
}
