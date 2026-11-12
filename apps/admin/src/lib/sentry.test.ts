import { describe, expect, it } from 'vitest';
import { eventsStatsSchema, hourlyCounts, issuesSchema, projectLabel, projectOf, substatusLabel, summarizeIssues } from './sentry';

// Forma real de GET /organizations/{org}/issues/ (recortada).
const rawIssue = (over: Record<string, unknown> = {}) => ({
  id: '7012345678',
  shortId: 'GYMBROS-APP-1',
  title: "TypeError: Cannot read properties of undefined (reading 'id')",
  culprit: '/login',
  level: 'error',
  status: 'unresolved',
  substatus: 'ongoing',
  isUnhandled: true,
  count: '42',
  userCount: 3,
  firstSeen: '2026-11-01T10:00:00.000Z',
  lastSeen: '2026-11-12T14:05:00.000Z',
  permalink: 'https://gymbros-mw.sentry.io/issues/7012345678/',
  project: { id: '4512413257105408', slug: 'gymbros-app', name: 'gymbros-app' },
  priority: 'high',
  stats: { '24h': [[1762956000, 1]] },
  ...over,
});

describe('issuesSchema', () => {
  it('lee la forma real y pasa count de string a número', () => {
    const [issue] = issuesSchema.parse([rawIssue()]);
    expect(issue?.count).toBe(42);
    expect(issue?.project.slug).toBe('gymbros-app');
  });

  it('rechaza un permalink que no es https de sentry.io', () => {
    expect(issuesSchema.safeParse([rawIssue({ permalink: 'javascript:alert(1)' })]).success).toBe(false);
    expect(issuesSchema.safeParse([rawIssue({ permalink: 'https://evil.example/issues/1' })]).success).toBe(false);
  });

  it('rechaza si Sentry cambia el formato', () => {
    expect(issuesSchema.safeParse({ detail: 'Invalid token' }).success).toBe(false);
    expect(issuesSchema.safeParse([rawIssue({ userCount: 'muchos' })]).success).toBe(false);
    expect(issuesSchema.safeParse([rawIssue({ lastSeen: 'ayer' })]).success).toBe(false);
    expect(eventsStatsSchema.safeParse({ data: [[1e20, [{ count: 1 }]]] }).success).toBe(false);
  });
});

describe('summarizeIssues', () => {
  const now = new Date('2026-11-12T15:00:00Z');
  const issues = issuesSchema.parse([
    rawIssue({ id: '1', firstSeen: '2026-11-12T03:00:00Z', substatus: 'new' }),
    rawIssue({ id: '2', substatus: 'regressed' }),
    rawIssue({ id: '3', substatus: 'escalating' }),
    rawIssue({ id: '4' }),
  ]);

  it('cuenta nuevos en 24 h, regresiones y escalando', () => {
    expect(summarizeIssues(issues, 4, now)).toEqual({ unresolved: 4, new24h: 1, regressed: 1, escalating: 1, partial: false });
  });

  it('marca parcial si Sentry tiene más de los traídos', () => {
    expect(summarizeIssues(issues, 130, now).partial).toBe(true);
  });
});

describe('events-stats', () => {
  it('suma los conteos de cada hora', () => {
    const stats = eventsStatsSchema.parse({ data: [[1762956000, [{ count: 2 }]], [1762959600, []]], start: 1, end: 2 });
    expect(hourlyCounts(stats)).toEqual([
      [1762956000, 2],
      [1762959600, 0],
    ]);
  });
});

describe('etiquetas', () => {
  it('traduce substatus y proyecto', () => {
    expect(substatusLabel('regressed')).toBe('Volvió a aparecer');
    expect(substatusLabel(null)).toBe('Sin resolver');
    expect(projectOf('gymbros-admin')).toBe('admin');
    expect(projectLabel('gymbros-app')).toBe('App');
    expect(projectLabel('otro')).toBe('otro');
  });
});
