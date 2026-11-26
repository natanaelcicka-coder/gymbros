import { describe, expect, it } from 'vitest';
import { gymToday } from '../format';
import { bodyReminderIcs, isBodyCheckDue, nextBodyCheckDate } from './reminder';

describe('nextBodyCheckDate', () => {
  it.each([
    ['2026-11-14', 1, '2026-12-14'],
    ['2026-11-14', 2, '2027-01-14'],
    ['2026-01-31', 1, '2026-02-28'],
    ['2024-01-31', 1, '2024-02-29'], // año bisiesto
    ['2026-12-31', 2, '2027-02-28'],
    ['2027-12-31', 2, '2028-02-29'], // cruza de año y cae en bisiesto
    ['2026-03-31', 1, '2026-04-30'],
    ['2024-02-29', 2, '2024-04-29'],
  ] as const)('%s + %s mes(es) = %s', (last, months, expected) => {
    expect(nextBodyCheckDate(last, months)).toBe(expected);
  });

  it.each(['', '2026-02-30', '2026-11-14T10:00:00Z', '14/11/2026'])('"%s" no es una fecha: falla', (last) => {
    expect(() => nextBodyCheckDate(last, 1)).toThrow(RangeError);
  });
});

describe('isBodyCheckDue', () => {
  it('sin primera medición no hay nada que recordar', () => {
    expect(isBodyCheckDue(null, 1, '2026-11-14')).toBe(false);
  });

  it('avisa justo el día, no un día antes', () => {
    expect(isBodyCheckDue('2026-10-14', 1, '2026-11-13')).toBe(false);
    expect(isBodyCheckDue('2026-10-14', 1, '2026-11-14')).toBe(true);
    expect(isBodyCheckDue('2026-10-14', 1, '2027-03-01')).toBe(true);
  });

  it('cada 2 meses espera el doble', () => {
    expect(isBodyCheckDue('2026-10-14', 2, '2026-12-13')).toBe(false);
    expect(isBodyCheckDue('2026-10-14', 2, '2026-12-14')).toBe(true);
  });

  it('hoy es la fecha de Buenos Aires: un timestamp UTC falla en vez de avisar un día antes', () => {
    // 14/11 a las 22:30 en Buenos Aires ya es 15/11 en UTC; toca recién el 15/11.
    const night = new Date('2026-11-15T01:30:00Z');
    expect(() => isBodyCheckDue('2026-10-15', 1, night.toISOString())).toThrow(RangeError);
    expect(isBodyCheckDue('2026-10-15', 1, gymToday(night))).toBe(false);
    expect(isBodyCheckDue('2026-10-15', 1, '2026-11-15')).toBe(true);
  });
});

describe('bodyReminderIcs', () => {
  const now = new Date('2026-11-14T15:30:45.123Z');

  it('es exactamente este archivo: sin nombre, medidas ni gimnasio', () => {
    expect(bodyReminderIcs({ months: 1, start: '2026-12-14', now })).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//GymBrOS//Mi progreso//ES',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:body-check@gymbros',
        'DTSTAMP:20261114T153045Z',
        'SEQUENCE:29911170',
        'DTSTART;VALUE=DATE:20261214',
        'RRULE:FREQ=MONTHLY;INTERVAL=1',
        'SUMMARY:Actualizar mis medidas en GymBrOS',
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:Actualizar mis medidas en GymBrOS',
        'TRIGGER:PT9H',
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('todas las líneas terminan en CRLF y ninguna pasa de 75 caracteres', () => {
    const ics = bodyReminderIcs({ months: 2, start: '2026-12-14', now });
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    for (const line of ics.split('\r\n')) expect(line.length).toBeLessThanOrEqual(75);
  });

  it('cada 2 meses cambia el intervalo', () => {
    const ics = bodyReminderIcs({ months: 2, start: '2026-12-14', now });
    expect(ics).toContain('\r\nRRULE:FREQ=MONTHLY;INTERVAL=2\r\n');
  });

  it('el UID es siempre el mismo: otra fecha u otro intervalo reemplazan la serie, no suman otra', () => {
    const uid = (text: string) => text.match(/UID:.*/)?.[0];
    const first = uid(bodyReminderIcs({ months: 1, start: '2026-12-14', now }));
    expect(first).toBe('UID:body-check@gymbros');
    expect(uid(bodyReminderIcs({ months: 1, start: '2027-01-20', now: new Date('2026-12-20T00:00:00Z') }))).toBe(first);
    expect(uid(bodyReminderIcs({ months: 2, start: '2026-12-14', now }))).toBe(first);
    expect(bodyReminderIcs({ months: 1, start: '2026-12-14' })).toMatch(/\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  });

  it('SEQUENCE crece con cada descarga: el archivo nuevo le gana al que ya se importó', () => {
    const sequence = (text: string) => Number(text.match(/\r\nSEQUENCE:(\d+)\r\n/)?.[1]);
    const first = sequence(bodyReminderIcs({ months: 2, start: '2027-01-14', now }));
    // Medición nueva un mes después: la fecha de inicio avanza.
    const later = new Date('2026-12-20T00:00:00Z');
    expect(sequence(bodyReminderIcs({ months: 2, start: '2027-02-20', now: later }))).toBeGreaterThan(first);
    // De "cada 2 meses" a "cada mes" un minuto después: la fecha de inicio retrocede y el archivo nuevo igual gana.
    const next = new Date(now.getTime() + 60_000);
    expect(sequence(bodyReminderIcs({ months: 1, start: '2026-12-14', now: next }))).toBe(first + 1);
    // RFC 5545 §3.8.7.4: un entero que entra en 32 bits (los minutos entran por miles de años).
    expect(
      sequence(bodyReminderIcs({ months: 1, start: '2126-12-14', now: new Date('2126-11-14T00:00:00Z') })),
    ).toBeLessThan(2 ** 31);
  });

  it('del 29 al 31 agenda el 28, para que ningún mes se saltee', () => {
    expect(bodyReminderIcs({ months: 1, start: '2027-01-31', now })).toContain('DTSTART;VALUE=DATE:20270128');
  });

  it.each(['hoy\r\nATTENDEE:x', '2026-13-45', '2026-02-30', '99999-01-01', '2026-12-14T00:00:00Z', ''])(
    'la fecha "%s" falla en vez de colarse en el archivo',
    (start) => {
      expect(() => bodyReminderIcs({ months: 1, start, now })).toThrow(RangeError);
    },
  );

  it.each(['1\r\nX:y', '1', 0, 3, 1.5, null])('el intervalo %j falla en vez de colarse en el archivo', (months) => {
    expect(() => bodyReminderIcs({ months: months as never, start: '2026-12-14', now })).toThrow(RangeError);
  });
});
