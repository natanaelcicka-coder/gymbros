import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BODY_DEFAULTS, type BodyMeasures } from '@gymbros/core';
import { BodyMeasureFields } from '@gymbros/ui';

// BodyMeasureFields vive en packages/ui, que no corre tests: se prueba acá, donde se usa.
const render = (value: BodyMeasures) =>
  renderToStaticMarkup(<BodyMeasureFields sex="male" value={value} onChange={() => {}} />);

describe('BodyMeasureFields: avisos', () => {
  it('con las medidas de ejemplo no avisa nada', () => {
    const html = render(BODY_DEFAULTS.male);
    expect(html).not.toContain('-aviso');
    expect(html).toContain('<p aria-live="polite" class="sr-only"></p>');
  });

  it('espalda 75,5: el aviso va debajo de la espalda y se suma a la descripción del campo y del deslizador', () => {
    const html = render({ ...BODY_DEFAULTS.male, back: 75.5 });
    expect(html).toMatch(/<p id="body-back-aviso"[^>]*>.*la figura usa 104 cm/);
    expect(html).toContain('aria-describedby="body-back-unit body-back-help body-back-aviso"');
    expect(html).toMatch(/type="range"[^>]*aria-describedby="body-back-aviso"/);
    expect(html.match(/id="body-\w+-aviso"/g)).toEqual(['id="body-back-aviso"']);
    expect(html).toContain('<p aria-live="polite" class="sr-only">Hay un aviso en la espalda.</p>');
  });

  it('el anuncio nombra las medidas en el orden de los controles y sin números', () => {
    const html = render({ ...BODY_DEFAULTS.male, back: 75.5, neck: 70 });
    expect(html).toContain('<p aria-live="polite" class="sr-only">Hay avisos en el cuello y la espalda.</p>');
  });
});
