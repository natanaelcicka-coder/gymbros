import { describe, expect, it } from 'vitest';
import {
  SCHEDULED_JOBS,
  appCheck,
  databaseCheck,
  deliveriesCheck,
  hourlySeries,
  jobsCheck,
  overallStatus,
  sentryCheck,
  type Check,
} from './system-status';
import { issuesSchema } from './sentry';

const check = (state: Check['state']): Check => ({ id: state, name: state, state, detail: '' });

describe('overallStatus', () => {
  it('rojo si algo falla, amarillo si hay atención o sin datos, verde si todo ok', () => {
    expect(overallStatus([check('ok'), check('fail'), check('warn')])).toBe('fail');
    expect(overallStatus([check('ok'), check('warn')])).toBe('warn');
    expect(overallStatus([check('ok'), check('unknown')])).toBe('warn');
    expect(overallStatus([check('ok'), check('ok')])).toBe('ok');
  });
});

describe('databaseCheck y appCheck', () => {
  it('la base: error falla, lenta atención', () => {
    expect(databaseCheck(false, 10).state).toBe('fail');
    expect(databaseCheck(true, 2500).state).toBe('warn');
    expect(databaseCheck(true, 80)).toMatchObject({ state: 'ok', detail: 'Responde (80 ms).' });
  });

  it('la app: sin URL sin datos, sin respuesta o 5xx falla, 3xx ok', () => {
    expect(appCheck(null).state).toBe('unknown');
    expect(appCheck({ status: null, ms: 5000 }).state).toBe('fail');
    expect(appCheck({ status: 503, ms: 100 }).state).toBe('fail');
    expect(appCheck({ status: 200, ms: 4000 }).state).toBe('warn');
    expect(appCheck({ status: 307, ms: 120 }).state).toBe('ok');
  });
});

describe('jobsCheck', () => {
  const now = new Date('2026-11-12T15:00:00Z');
  const allOk = SCHEDULED_JOBS.map((j) => ({ job: j.job, started_at: '2026-11-12T05:00:00Z', ok: true }));

  it('sin datos si no hay corridas o no se pudo leer', () => {
    expect(jobsCheck(null, now).state).toBe('unknown');
    expect(jobsCheck([], now).state).toBe('unknown');
  });

  it('ok si todas corrieron a horario', () => {
    expect(jobsCheck(allOk, now).state).toBe('ok');
  });

  it('atención si una tuvo errores en 24 h', () => {
    const runs = [{ job: 'emit_invoices', started_at: '2026-11-12T03:10:00Z', ok: false }, ...allOk];
    expect(jobsCheck(runs, now)).toMatchObject({ state: 'warn', detail: expect.stringContaining('Emitir cuotas') });
  });

  it('un error viejo no cuenta', () => {
    const runs = [{ job: 'emit_invoices', started_at: '2026-11-10T03:10:00Z', ok: false }, ...allOk];
    expect(jobsCheck(runs, now).state).toBe('ok');
  });

  it('falla si una diaria no corre hace más de 26 h, o falta y vemos corridas más viejas que eso', () => {
    const late = allOk.map((r) => (r.job === 'cleanup' ? { ...r, started_at: '2026-11-11T05:00:00Z' } : r));
    expect(jobsCheck(late, now)).toMatchObject({ state: 'fail', detail: expect.stringContaining('Limpieza') });
    const old = { job: 'cleanup', started_at: '2026-11-10T05:00:00Z', ok: true };
    expect(jobsCheck([old, ...allOk.filter((r) => r.job !== 'due_reminders')], now)).toMatchObject({
      state: 'fail',
      detail: expect.stringContaining('Avisos de vencimiento'),
    });
  });

  it('en un entorno nuevo, una tarea a la que todavía no le tocó correr no es falla', () => {
    // Solo corrieron las diarias de hoy: la semanal todavía no tuvo su lunes.
    expect(jobsCheck(allOk.filter((r) => r.job !== 'weekly_owner_summary'), now).state).toBe('ok');
  });

  it('la semanal aguanta hasta 8 días', () => {
    const weekly = allOk.map((r) =>
      r.job === 'weekly_owner_summary' ? { ...r, started_at: '2026-11-09T12:00:00Z' } : r,
    );
    expect(jobsCheck(weekly, now).state).toBe('ok');
  });
});

describe('deliveriesCheck', () => {
  it('trabada → falla, fallidos en 24 h → atención, histórico solo se informa', () => {
    expect(deliveriesCheck(null).state).toBe('unknown');
    expect(deliveriesCheck({ pending: 5, sending: 0, failed: 0, failed_24h: 1, overdue: 2 })).toMatchObject({
      state: 'fail',
      detail: expect.stringContaining('2 avisos atrasados'),
    });
    expect(deliveriesCheck({ pending: 0, sending: 0, failed: 3, failed_24h: 1, overdue: 0 })).toMatchObject({
      state: 'warn',
      detail: expect.stringContaining('1 aviso falló'),
    });
    expect(deliveriesCheck({ pending: 3, sending: 0, failed: 2, failed_24h: 0, overdue: 0 })).toMatchObject({
      state: 'ok',
      detail: expect.stringContaining('fallidos en total: 2'),
    });
    // Base sin la migración nueva: sin esos campos no se marca nada.
    expect(deliveriesCheck({ pending: 3, sending: 0, failed: 2 }).state).toBe('ok');
  });
});

describe('sentryCheck', () => {
  const now = new Date('2026-11-12T15:00:00Z');
  const issue = (substatus: string, firstSeen = '2026-11-01T00:00:00Z') => ({
    id: substatus,
    shortId: 'GYMBROS-APP-1',
    title: 'Error',
    culprit: '/login',
    level: 'error',
    substatus,
    count: '1',
    userCount: 1,
    firstSeen,
    lastSeen: '2026-11-12T14:00:00Z',
    permalink: 'https://gymbros-mw.sentry.io/issues/1/',
    project: { id: '1', slug: 'gymbros-app', name: 'gymbros-app' },
  });

  it('sin token explica cómo conectarlo, con error no muestra el mensaje crudo', () => {
    expect(sentryCheck({ kind: 'missing-token' }, now)).toMatchObject({
      state: 'unknown',
      detail: expect.stringContaining('SENTRY_API_TOKEN'),
    });
    expect(sentryCheck({ kind: 'error' }, now).detail).toBe('No pudimos leer Sentry. Probá de nuevo en un rato.');
    expect(sentryCheck({ kind: 'bad-token' }, now)).toMatchObject({
      state: 'unknown',
      detail: expect.stringContaining('revisá SENTRY_API_TOKEN'),
    });
  });

  it('ok sin errores o sin nada nuevo; atención con nuevos o regresiones', () => {
    const ok = (raw: unknown[], total: number) =>
      sentryCheck({ kind: 'ok', data: { issues: issuesSchema.parse(raw), total, hourly: [] } }, now);
    expect(ok([], 0).state).toBe('ok');
    expect(ok([issue('ongoing')], 1).state).toBe('ok');
    expect(ok([issue('regressed')], 1).state).toBe('warn');
    expect(ok([issue('new', '2026-11-12T10:00:00Z')], 1)).toMatchObject({
      state: 'warn',
      detail: '1 sin resolver · 1 nuevo en 24 h · 0 volvieron a aparecer.',
    });
    expect(ok([issue('ongoing')], 150).detail).toContain('al menos 0 nuevos');
  });
});

describe('hourlySeries', () => {
  it('etiqueta las horas en la zona de Argentina y resume el pico', () => {
    // 17:00 UTC = 14 h en Buenos Aires.
    const t17 = Date.UTC(2026, 10, 12, 17) / 1000;
    const series = hourlySeries([
      [t17 - 3600, 2],
      [t17, 10],
      [t17 + 3600, 0],
    ]);
    expect(series.bars.map((b) => b.hour)).toEqual(['13', '14', '15']);
    expect(series.max).toBe(10);
    expect(series.summary).toBe('12 errores en las últimas 24 h, el pico fue a las 14 h (10).');
  });

  it('sin errores lo dice', () => {
    expect(hourlySeries([[0, 0]]).summary).toBe('Sin errores en las últimas 24 h.');
    expect(hourlySeries([]).summary).toBe('Sin errores en las últimas 24 h.');
  });
});
