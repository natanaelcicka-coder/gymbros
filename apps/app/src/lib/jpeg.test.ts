import { describe, expect, it } from 'vitest';
import { inspectJpeg, stripJpegMetadata } from './jpeg';

const segment = (marker: number, payload: number[]) => {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
};
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const sof = (width: number, height: number) =>
  segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3]);
const jfif = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), 0xff, 0xda, 0, 2, 0xff, 0xd9]);

// Encabezado + SOS con datos comprimidos (un 0xFF escapado y un RST adentro) + EOI.
const scan = [...segment(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd3, 0x56, 0xff, 0xd9];
const withScan = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), ...scan]);

// TIFF mínimo (big endian) con una IFD de entradas { tag, tipo SHORT, 1 valor }.
// prettier-ignore
const tiff = (...tags: [number, number][]) => [
  ...ascii('MM'), 0, 0x2a, 0, 0, 0, 8, 0, tags.length,
  ...tags.flatMap(([tag, value]) => [tag >> 8, tag & 0xff, 0, 3, 0, 0, 0, 1, value >> 8, value & 0xff, 0, 0]),
  0, 0, 0, 0,
];
// El que agrega el canvas de Safari: ColorSpace, PixelXDimension y PixelYDimension.
const safariExif = segment(0xe1, [...ascii('Exif'), 0, 0, ...tiff([0xa001, 1], [0xa002, 512], [0xa003, 512])]);
// Uno con GPSInfo (0x8825) y latitud: la ubicación de la casa.
const gpsExif = segment(0xe1, [...ascii('Exif'), 0, 0, ...tiff([0x8825, 26], [0x0001, 0x4e00], [0x0002, 34])]);
const xmp = segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/'), 0, ...ascii('<x:xmpmeta/>')]);
const iptc = segment(0xed, [...ascii('Photoshop 3.0'), 0, 1, 2]);
const comment = segment(0xfe, ascii('Av. Siempreviva 742'));
const mpf = segment(0xe2, [...ascii('MPF'), 0, 1, 2]);
const icc = segment(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1, 9, 9, 9]);
const adobe = segment(0xee, [...ascii('Adobe'), 0, 100, 0, 0, 0, 0, 1]);

describe('inspectJpeg', () => {
  it('acepta lo que sale del canvas (JFIF, sin metadatos)', () => {
    expect(inspectJpeg(jpeg(jfif, sof(512, 512)))).toEqual({ width: 512, height: 512 });
  });

  it('rechaza una foto con EXIF (red de seguridad si no se limpió)', () => {
    const exif = segment(0xe1, [...ascii('Exif'), 0, 0, 1, 2, 3]);
    expect(() => inspectJpeg(jpeg(jfif, exif, sof(512, 512)))).toThrow('metadata');
  });

  it('rechaza XMP e IPTC', () => {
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

describe('stripJpegMetadata', () => {
  it('saca el EXIF que agrega Safari y la foto pasa (el bug del iPhone)', () => {
    const photo = withScan(jfif, safariExif, sof(512, 512));
    expect(() => inspectJpeg(photo)).toThrow('metadata');
    const clean = stripJpegMetadata(photo);
    expect(clean).toEqual(withScan(jfif, sof(512, 512)));
    expect(inspectJpeg(clean)).toEqual({ width: 512, height: 512 });
  });

  it('saca GPS, XMP, IPTC, comentarios y MPF; conserva JFIF, ICC y Adobe', () => {
    const photo = withScan(jfif, gpsExif, xmp, icc, mpf, iptc, comment, adobe, sof(300, 200));
    const clean = stripJpegMetadata(photo);
    expect(clean).toEqual(withScan(jfif, icc, adobe, sof(300, 200)));
    expect(Buffer.from(clean).includes('Exif')).toBe(false);
    expect(Buffer.from(clean).includes('Siempreviva')).toBe(false);
    expect(inspectJpeg(clean)).toEqual({ width: 300, height: 200 });
  });

  it('deja intactos los datos comprimidos (con 0xFF escapado y RST) y corta lo pegado después del EOI', () => {
    const photo = new Uint8Array([...withScan(gpsExif, sof(8, 8)), ...ascii('Exif despues del EOI')]);
    const clean = stripJpegMetadata(photo);
    expect([...clean.subarray(clean.length - scan.length)]).toEqual(scan);
    expect(clean).toEqual(withScan(sof(8, 8)));
  });

  it('saca metadatos entre barridos de un JPEG progresivo', () => {
    const photo = new Uint8Array([0xff, 0xd8, ...sof(8, 8), ...scan.slice(0, -2), ...comment, ...scan]);
    expect(stripJpegMetadata(photo)).toEqual(new Uint8Array([0xff, 0xd8, ...sof(8, 8), ...scan.slice(0, -2), ...scan]));
  });

  it('ignora el relleno 0xFF entre segmentos', () => {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xff, ...jfif, 0xff, 0xff, ...sof(8, 8), ...scan]);
    expect(stripJpegMetadata(photo)).toEqual(withScan(jfif, sof(8, 8)));
  });

  it('rechaza un JPEG cortado sin colgarse', () => {
    expect(() => stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x40, 1, 2]))).toThrow('corrupt');
    expect(() => stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toThrow('corrupt');
    expect(() => stripJpegMetadata(withScan(sof(8, 8)).subarray(0, -2))).toThrow('corrupt'); // sin EOI
    expect(() => stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]))).toThrow('corrupt'); // largo 0
    expect(() => stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0x12, 0x34]))).toThrow('corrupt');
  });

  it('rechaza lo que no es JPEG', () => {
    expect(() => stripJpegMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toThrow(
      'not_jpeg',
    );
    expect(() => stripJpegMetadata(new Uint8Array([]))).toThrow('not_jpeg');
  });

  it('descarta lo que no está en la lista blanca: JFXX, JFIF con miniatura, JPGn, EXP y APP14 con cola', () => {
    const secret = ascii('GPS -34.60,-58.38');
    const jfxx = segment(0xe0, [...ascii('JFXX'), 0, 0x10, ...gpsExif]);
    const jfifThumb = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 9, 9, 9]);
    const adobeTail = segment(0xee, [...ascii('Adobe'), 0, 100, 0, 0, 0, 0, 1, ...secret]);
    const photo = withScan(jfxx, jfifThumb, segment(0xf0, secret), adobeTail, segment(0xdf, secret), sof(8, 8));
    const clean = stripJpegMetadata(photo);
    expect(clean).toEqual(withScan(sof(8, 8)));
    expect(Buffer.from(clean).includes('GPS')).toBe(false);
  });

  it('rechaza más de 300 KB antes de recorrer el archivo', () => {
    expect(() => stripJpegMetadata(new Uint8Array(2 * 1024 * 1024).fill(0xff))).toThrow('too_big');
  });
});
