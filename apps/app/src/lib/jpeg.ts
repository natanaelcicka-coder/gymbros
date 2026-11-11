/**
 * Revisa una foto de perfil antes de guardarla (T61). El navegador ya la re-codifica con <canvas>,
 * pero eso se puede saltear: acá se vuelve a mirar, sin dependencias, leyendo los marcadores del JPEG.
 * Rechaza lo que traiga metadatos (EXIF puede llevar la ubicación GPS de la casa) y lo que no sea JPEG.
 */
export type JpegInfo = { width: number; height: number };

export class JpegRejected extends Error {
  constructor(public readonly reason: 'not_jpeg' | 'metadata' | 'corrupt' | 'too_big' | 'dimensions') {
    super(reason);
    this.name = 'JpegRejected';
  }
}

const MAX_BYTES = 300 * 1024;
const MAX_SIDE = 1024;
// Marcadores SOF con alto y ancho (todos los C0–CF menos DHT C4, JPG C8 y DAC CC).
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

const startsWith = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

export function inspectJpeg(bytes: Uint8Array): JpegInfo {
  if (bytes.length > MAX_BYTES) throw new JpegRejected('too_big');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new JpegRejected('not_jpeg');

  let at = 2;
  let size: JpegInfo | null = null;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new JpegRejected('corrupt');
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // relleno
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break; // fin o comienzo de la imagen comprimida
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2 || at + 2 + length > bytes.length) throw new JpegRejected('corrupt');
    const data = at + 4;

    // APP1 = EXIF o XMP; APP13 = IPTC/Photoshop; APP2 con ICC se acepta (perfil de color, sin datos personales).
    if (marker === 0xe1 && (startsWith(bytes, data, 'Exif') || startsWith(bytes, data, 'http://ns.adobe.com/'))) {
      throw new JpegRejected('metadata');
    }
    if (marker === 0xed) throw new JpegRejected('metadata');
    if (SOF.has(marker)) {
      size = { height: (bytes[data + 1]! << 8) | bytes[data + 2]!, width: (bytes[data + 3]! << 8) | bytes[data + 4]! };
    }
    at += 2 + length;
  }

  if (!size) throw new JpegRejected('corrupt');
  if (size.width < 1 || size.height < 1 || size.width > MAX_SIDE || size.height > MAX_SIDE) {
    throw new JpegRejected('dimensions');
  }
  return size;
}
