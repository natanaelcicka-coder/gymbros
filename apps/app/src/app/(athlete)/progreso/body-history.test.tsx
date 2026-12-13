import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BODY_DEFAULTS, BODY_ESTIMATE_NOTICE, BODY_SHAPE_NEUTRAL } from '@gymbros/core';

// La acción de borrar es del servidor ('use server'): acá solo se mira lo que se dibuja.
vi.mock('@/server/actions/body', () => ({ deleteBodyMeasurementAction: vi.fn() }));

const { BodyHistory } = await import('./body-history');

const entry = {
  id: 'a',
  measuredOn: '2026-11-01',
  measures: BODY_DEFAULTS.male,
  note: null,
  shape: BODY_SHAPE_NEUTRAL,
};

describe('BodyHistory: aviso de estimación', () => {
  it('va arriba del gráfico y de la tabla, en el recuadro con ícono y no en letra gris', () => {
    const html = renderToStaticMarkup(<BodyHistory sex="male" entries={[entry]} broken={[]} />);
    const notice = html.indexOf(BODY_ESTIMATE_NOTICE);
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(html.indexOf('Qué mirar en el gráfico'));
    expect(notice).toBeLessThan(html.indexOf('<table'));
    expect(html).toMatch(/<p class="[^"]*bg-muted[^"]*"><svg aria-hidden="true"[^>]*>.*?<\/svg>Estos números son/);
    expect(html.split(BODY_ESTIMATE_NOTICE)).toHaveLength(2);
  });

  it('sin mediciones no hay números: tampoco el aviso', () => {
    expect(renderToStaticMarkup(<BodyHistory sex="male" entries={[]} broken={[]} />)).not.toContain(
      BODY_ESTIMATE_NOTICE,
    );
  });
});
