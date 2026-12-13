import { describe, expect, it } from 'vitest';
import { followNote, noteForDate, noteOn } from './body-note';

const entries = [
  { measuredOn: '2026-11-10', note: 'en ayunas' },
  { measuredOn: '2026-11-20', note: null },
  { measuredOn: '2026-11-26', note: 'después de entrenar' },
];

describe('noteOn', () => {
  it('el campo arranca con la nota de la medición de ese día: volver a guardar no la borra', () => {
    expect(noteOn(entries, '2026-11-26')).toBe('después de entrenar');
  });

  it('sin medición ese día, o sin nota, arranca vacío', () => {
    expect(noteOn(entries, '2026-11-25')).toBe('');
    expect(noteOn(entries, '2026-11-20')).toBe('');
    expect(noteOn([], '2026-11-26')).toBe('');
    expect(noteOn(entries, '')).toBe('');
  });
});

describe('noteForDate', () => {
  it('al cambiar la fecha, la nota pasa a ser la de la medición de ese día', () => {
    expect(noteForDate(entries, 'después de entrenar', '2026-11-26', '2026-11-10')).toBe('en ayunas');
    expect(noteForDate(entries, '', '2026-11-25', '2026-11-10')).toBe('en ayunas');
  });

  it('a un día sin medición (o sin nota) queda vacía: no se arrastra la nota de otro día', () => {
    expect(noteForDate(entries, 'en ayunas', '2026-11-10', '2026-11-25')).toBe('');
    expect(noteForDate(entries, 'en ayunas', '2026-11-10', '2026-11-20')).toBe('');
  });

  it('lo que ya se escribió a mano no se pisa', () => {
    expect(noteForDate(entries, 'me medí tarde', '2026-11-26', '2026-11-10')).toBe('me medí tarde');
    expect(noteForDate(entries, 'me medí tarde', '2026-11-25', '2026-11-24')).toBe('me medí tarde');
  });

  it('un espacio de más no cuenta como escrito a mano', () => {
    expect(noteForDate(entries, 'en ayunas \n', '2026-11-10', '2026-11-26')).toBe('después de entrenar');
  });
});

describe('followNote', () => {
  it('si se borra la medición con nota, el campo se vacía: la nota borrada no se vuelve a guardar', () => {
    expect(followNote('lesión rodilla', 'lesión rodilla', '')).toBe('');
    expect(followNote('lesión rodilla \n', 'lesión rodilla', '')).toBe('');
  });

  it('lo escrito a mano después no se pisa', () => {
    expect(followNote('me medí tarde', 'lesión rodilla', '')).toBe('me medí tarde');
    expect(followNote('me medí tarde', '', 'en ayunas')).toBe('me medí tarde');
  });
});
