import { describe, expect, it } from 'vitest';
import { inspectJpeg } from './jpeg';

const segment = (marker: number, payload: number[]) => {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
};
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const sof = (width: number, height: number) => segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3]);
const jfif = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), 0xff, 0xda, 0, 2, 0xff, 0xd9]);

describe('inspectJpeg', () => {
  it('acepta lo que sale del canvas (JFIF, sin metadatos)', () => {
    expect(inspectJpeg(jpeg(jfif, sof(512, 512)))).toEqual({ width: 512, height: 512 });
  });

  it('rechaza una foto con EXIF (puede traer el GPS)', () => {
    const exif = segment(0xe1, [...ascii('Exif'), 0, 0, 1, 2, 3]);
    expect(() => inspectJpeg(jpeg(jfif, exif, sof(512, 512)))).toThrow('metadata');
  });

  it('rechaza XMP e IPTC', () => {
    const xmp = segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/'), 0]);
    expect(() => inspectJpeg(jpeg(xmp, sof(10, 10)))).toThrow('metadata');
    expect(() => inspectJpeg(jpeg(segment(0xed, [1, 2]), sof(10, 10)))).toThrow('metadata');
  });

  it('rechaza un PNG renombrado', () => {
    expect(() => inspectJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toThrow('not_jpeg');
  });

  it('rechaza archivos de más de 300 KB', () => {
    expect(() => inspectJpeg(new Uint8Array(2 * 1024 * 1024))).toThrow('too_big');
  });

  it('rechaza imágenes de más de 1024 px', () => {
    expect(() => inspectJpeg(jpeg(jfif, sof(4000, 3000)))).toThrow('dimensions');
  });

  it('rechaza un JPEG cortado', () => {
    expect(() => inspectJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x40, 1, 2]))).toThrow('corrupt');
  });
});
