import 'server-only';
import { blindIndex, normalizePhone, rethrowConfigError } from '@gymbros/crypto';
import { createClient } from '@/lib/supabase/server';
import { memberAvatarUrls } from '@/server/avatars';

export type MemberRow = {
  gym_member_id: string;
  member_number: number;
  display_name: string;
  phone_hint: string | null;
  linked: boolean;
  status: string;
  access_status: string;
  medical_valid: boolean;
  balance_due: string | null;
  last_checkin_at: string | null;
};

export type MemberSearchResult = { rows: MemberRow[]; avatars: Record<string, string>; error: boolean };

export const PAGE_SIZE = 30;

/** Filtros de la lista: deuda, apto y las tres luces del semáforo de acceso (08_MOBILE §9). */
export const MEMBER_FILTERS = ['deuda', 'apto', 'green', 'yellow', 'red'] as const;
export type MemberFilter = (typeof MEMBER_FILTERS)[number];

/** Si lo que se escribió parece un teléfono, se busca por índice ciego (02 §5.2). */
function asPhoneHmac(query: string): string | null {
  try {
    return blindIndex(normalizePhone(query).indexKey);
  } catch (error) {
    rethrowConfigError(error);
    return null;
  }
}

/** La usan la página (sin texto) y la Server Action del buscador (con texto, que nunca va en la URL). */
export async function searchMembers(input: {
  gymId: string;
  query: string;
  archived: boolean;
  filter: MemberFilter | null;
  offset: number;
  /** El entrenador no busca por teléfono (la RPC le responde FORBIDDEN): lo que escriba se busca como nombre. */
  byPhone?: boolean;
}): Promise<MemberSearchResult> {
  const supabase = await createClient();
  const query = input.query.trim();
  const hmac = input.byPhone && query.length >= 6 ? asPhoneHmac(query) : null;

  const { data, error } = await supabase.rpc('search_gym_members', {
    p_gym_id: input.gymId,
    // Un número de socio (#7) puede tener un solo dígito; un nombre necesita dos letras.
    p_query: (hmac ? null : query.length >= 2 || /^#?\d+$/.test(query) ? query : null) as unknown as string,
    p_phone_hmac: hmac as unknown as string,
    p_status: input.archived ? 'archived' : 'active',
    p_limit: PAGE_SIZE,
    p_offset: input.offset,
    // "Apto" trae los vencidos; al dueño también los que vencen en 30 días (es dato de salud).
    p_filter: input.filter as unknown as string,
  });

  const rows = (data as unknown as MemberRow[] | null) ?? [];
  const avatars = await memberAvatarUrls(
    supabase,
    input.gymId,
    rows.filter((row) => row.linked).map((row) => row.gym_member_id),
  );
  return { rows, avatars: Object.fromEntries(avatars), error: Boolean(error) };
}
