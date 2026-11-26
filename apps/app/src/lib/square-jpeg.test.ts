import { describe, expect, it } from 'vitest';
import { fitWithin, frameSquare } from './square-jpeg';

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

describe('achicar la foto del apto', () => {
  it('lleva el lado mayor al tope y mantiene la proporción, parada o acostada', () => {
    // Foto de celular de 12 MP.
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('nunca agranda una imagen que ya entra', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });

  it('una tira muy larga no queda con un lado en cero', () => {
    expect(fitWithin(20000, 3, 1600)).toEqual({ width: 1600, height: 1 });
  });
});
