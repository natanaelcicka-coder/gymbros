import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BODY_DEFAULTS, BODY_SHAPE_NEUTRAL } from '@gymbros/core';

// Guardar es del servidor ('use server') y el visor 3D solo carga en el navegador: acá solo se mira el formulario.
vi.mock('@/server/actions/body', () => ({ saveBodyMeasurementAction: vi.fn() }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));

const { BodyStudio } = await import('./body-studio');

const today = '2026-11-28';
const entry = (measuredOn: string, note: string | null) => ({
  id: measuredOn,
  measuredOn,
  measures: BODY_DEFAULTS.male,
  note,
  shape: BODY_SHAPE_NEUTRAL,
});
const noteField = (entries: ReturnType<typeof entry>[]) =>
  renderToStaticMarkup(<BodyStudio sex="male" entries={entries} today={today} underBar={false} />).match(
    /<textarea[^>]*id="body-note"[^>]*>([^<]*)<\/textarea>/,
  )?.[1];

describe('BodyStudio: nota de la medición', () => {
  it('arranca con la nota de la medición de hoy: volver a guardar el mismo día no la borra', () => {
    expect(noteField([entry('2026-11-01', 'en ayunas'), entry(today, 'lesión rodilla')])).toBe('lesión rodilla');
  });

  it('sin medición hoy arranca vacía: no arrastra la nota de otro día', () => {
    expect(noteField([entry('2026-11-01', 'en ayunas')])).toBe('');
  });
});
