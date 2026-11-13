export type Suggestion = { gym_member_id: string; display_name: string; same_phone: boolean };
type MemberRow = { id: string; display_name: string };

export const MAX_SUGGESTIONS = 50;

/** Palabras del nombre para buscar fichas parecidas; solo letras y números, así no rompen el filtro de PostgREST. */
export function nameTokens(name: string): string[] {
  const tokens = name
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((token) => token.length >= 2);
  return [...new Set(tokens)].slice(0, 4);
}

/** Primero la ficha con el mismo teléfono, después nombres parecidos y al final el resto A–Z, sin repetir. */
export function rankSuggestions(byPhone: MemberRow[], byName: MemberRow[], rest: MemberRow[]): Suggestion[] {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  const add = (rows: MemberRow[], samePhone: boolean) => {
    for (const row of rows) {
      if (out.length >= MAX_SUGGESTIONS) return;
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({ gym_member_id: row.id, display_name: row.display_name, same_phone: samePhone });
    }
  };
  add(byPhone, true);
  add(byName, false);
  add(rest, false);
  return out;
}
