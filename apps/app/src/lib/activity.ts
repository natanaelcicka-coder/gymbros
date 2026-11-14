import { gymToday } from '@gymbros/core';

export type WeekCount = { week: string; label: string; count: number; current: boolean };

// Lunes de la semana de una fecha aaaa-mm-dd (las fechas de negocio se leen en UTC, como en formatDate).
function monday(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/** Check-ins por semana (lunes a domingo, en hora argentina), de la más vieja a la actual. */
export function weeklyCounts(timestamps: string[], today: string, weeks = 8): WeekCount[] {
  const current = monday(today);
  const starts = Array.from({ length: weeks }, (_, i) => {
    const date = new Date(`${current}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 7 * (weeks - 1 - i));
    return date.toISOString().slice(0, 10);
  });
  const counts = new Map(starts.map((week) => [week, 0]));
  for (const at of timestamps) {
    const week = monday(gymToday(new Date(at)));
    if (counts.has(week)) counts.set(week, counts.get(week)! + 1);
  }
  return starts.map((week) => ({
    week,
    label: `${week.slice(8, 10)}/${week.slice(5, 7)}`,
    count: counts.get(week)!,
    current: week === current,
  }));
}

/** Desde cuándo pedir check-ins para `weeklyCounts`: el lunes de la semana más vieja, a las 0 h de Argentina (UTC−3). */
export function activitySince(today: string, weeks = 8): string {
  const date = new Date(`${monday(today)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 7 * (weeks - 1));
  return `${date.toISOString().slice(0, 10)}T03:00:00Z`;
}

/** Semanas seguidas con al menos un check-in, contando hacia atrás desde la pasada (la actual suma si ya vino). */
export function weekStreak(weeks: WeekCount[]): number {
  let streak = 0;
  for (let i = weeks.length - 1; i >= 0; i--) {
    const week = weeks[i]!;
    if (week.count > 0) streak++;
    else if (!week.current) break;
  }
  return streak;
}
