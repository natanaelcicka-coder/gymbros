// Forma de las respuestas de la API de Sentry que usa /estado. Es un borde de confianza:
// si Sentry cambia el formato, el parseo falla y la pantalla muestra "sin datos" en vez de romper.
import { z } from 'zod';

// Solo links https a sentry.io: el permalink termina en un href y no puede ser "javascript:".
const sentryUrl = z.url({ protocol: /^https$/, hostname: /(^|\.)sentry\.io$/ });
// Fecha que Date entiende: si no, formatDateTime tira RangeError y se cae toda la página.
const sentryDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)));

const issueSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  title: z.string(),
  culprit: z.string().nullish(),
  level: z.string(),
  substatus: z.string().nullish(),
  count: z.coerce.number(),
  userCount: z.number(),
  firstSeen: sentryDate,
  lastSeen: sentryDate,
  permalink: sentryUrl,
  project: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
});

export const issuesSchema = z.array(issueSchema);
export type SentryIssue = z.infer<typeof issueSchema>;

// events-stats: [[epochSeconds, [{ count }]], ...]
export const eventsStatsSchema = z.object({
  // Tope de segundos para que new Date(ts * 1000) sea siempre una fecha válida.
  data: z.array(z.tuple([z.number().int().nonnegative().max(8.64e12), z.array(z.object({ count: z.number() }))])),
});

export type SentryOverview = {
  issues: SentryIssue[];
  /** Total de issues sin resolver según Sentry (header x-hits); puede ser más que los traídos. */
  total: number;
  hourly: [number, number][];
};

export type SentryResult =
  | { kind: 'ok'; data: SentryOverview }
  | { kind: 'missing-token' }
  | { kind: 'bad-token' }
  | { kind: 'error' };

export type IssuesSummary = { unresolved: number; new24h: number; regressed: number; escalating: number; partial: boolean };

/** Cuenta nuevos (primera vez en 24 h), regresiones y escalando sobre los issues traídos. */
export function summarizeIssues(issues: SentryIssue[], total: number, now: Date): IssuesSummary {
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  return {
    unresolved: total,
    new24h: issues.filter((i) => new Date(i.firstSeen).getTime() >= dayAgo).length,
    regressed: issues.filter((i) => i.substatus === 'regressed').length,
    escalating: issues.filter((i) => i.substatus === 'escalating').length,
    // Si Sentry tiene más de los que trajimos, los conteos son "al menos".
    partial: total > issues.length,
  };
}

const SUBSTATUS: Record<string, string> = {
  new: 'Nuevo',
  regressed: 'Volvió a aparecer',
  ongoing: 'En curso',
  escalating: 'Escalando',
};

export const substatusLabel = (substatus: string | null | undefined) => SUBSTATUS[substatus ?? ''] ?? 'Sin resolver';

export type ProjectFilter = 'app' | 'admin';
export const projectFilterSchema = z.enum(['app', 'admin']).optional().catch(undefined);

/** "gymbros-app" → "App", "gymbros-admin" → "Admin". */
export function projectOf(slug: string): ProjectFilter | null {
  return slug.endsWith('-admin') ? 'admin' : slug.endsWith('-app') ? 'app' : null;
}

export function projectLabel(slug: string): string {
  const project = projectOf(slug);
  return project === 'admin' ? 'Admin' : project === 'app' ? 'App' : slug;
}

/** events-stats → [epochSegundos, errores] por hora. */
export const hourlyCounts = (stats: z.infer<typeof eventsStatsSchema>): [number, number][] =>
  stats.data.map(([ts, values]) => [ts, values.reduce((sum, v) => sum + v.count, 0)]);
