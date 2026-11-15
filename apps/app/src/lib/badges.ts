import { isBadge, type BadgeKey } from '@gymbros/core';

export type BadgeRow = { badge: BadgeKey; value: number; level: number | null; next: number | null };
export type EarnedBadge = { id: string; badge: BadgeKey; level: number };

const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const rows = (raw: unknown): Record<string, unknown>[] =>
  Array.isArray(raw) ? raw.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : [];

/** Insignias ganadas recién (de my_badges o del check-in): solo las conocidas y bien formadas. */
export function parseEarned(raw: unknown): EarnedBadge[] {
  return rows(raw).flatMap((r) => {
    const level = num(r.level);
    return isBadge(r.badge) && typeof r.id === 'string' && level ? [{ id: r.id, badge: r.badge, level }] : [];
  });
}

/** Lo que devuelve my_badges, sin confiar en la forma: lo desconocido se descarta. */
export function parseBadges(raw: unknown): { badges: BadgeRow[]; unseen: EarnedBadge[] } {
  const data = raw && typeof raw === 'object' ? (raw as { badges?: unknown; unseen?: unknown }) : {};
  const badges = rows(data.badges).flatMap((r) =>
    isBadge(r.badge) ? [{ badge: r.badge, value: num(r.value) ?? 0, level: num(r.level), next: num(r.next) }] : [],
  );
  return { badges, unseen: parseEarned(data.unseen) };
}
