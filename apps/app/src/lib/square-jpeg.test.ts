import { describe, expect, it } from 'vitest';
import { frameSquare } from './square-jpeg';

describe('encuadre de la foto', () => {
  it('con zoom 1 y centrada recorta el cuadrado del medio', () => {
    // 2000×1000 en un visor de 200: escala 0,2; centrada, la esquina queda en x = (200 − 400) / 2.
    const { area } = frameSquare(2000, 1000, 200, 1, -100, 0);
    expect(area).toEqual({ x: 500, y: 0, size: 1000 });
  });

  it('con zoom 2 el recorte es la mitad de chico', () => {
    expect(frameSquare(1000, 1000, 200, 2, -100, -100).area).toEqual({ x: 250, y: 250, size: 500 });
  });

  it('no deja arrastrar la foto fuera del visor', () => {
    const lejos = frameSquare(1000, 1000, 200, 2, 500, -9999);
    expect([lejos.ox, lejos.oy]).toEqual([0, -200]);
    expect(lejos.area).toEqual({ x: 0, y: 500, size: 500 });
  });
});
