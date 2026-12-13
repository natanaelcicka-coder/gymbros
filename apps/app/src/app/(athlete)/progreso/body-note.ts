import type { BodyEntry } from '@/server/body';

type Noted = Pick<BodyEntry, 'measuredOn' | 'note'>;

/** La nota guardada con la medición de ese día; '' si ese día no hay medición o no tiene nota. */
export const noteOn = (entries: Noted[], date: string) =>
  entries.find((entry) => entry.measuredOn === date)?.note ?? '';

/** La nota del campo cuando la guardada pasa de `before` a `after`: la sigue, salvo que se haya escrito otra cosa. */
export const followNote = (note: string, before: string, after: string) => (note.trim() === before ? after : note);

/**
 * La nota del campo al cambiar la fecha: sigue a la medición del día elegido. Si ya se escribió otra cosa, queda:
 * lo escrito a mano no se pisa.
 */
export const noteForDate = (entries: Noted[], note: string, from: string, to: string) =>
  followNote(note, noteOn(entries, from), noteOn(entries, to));
