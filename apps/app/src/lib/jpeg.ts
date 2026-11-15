/**
 * Revisa una foto de perfil antes de guardarla (T61). El navegador ya la re-codifica con <canvas>,
 * pero eso se puede saltear (y Safari igual le agrega un EXIF propio): por eso el servidor primero la
 * limpia con stripJpegMetadata y después la valida con inspectJpeg, sin dependencias, leyendo los marcadores.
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

const isRst = (marker: number) => marker >= 0xd0 && marker <= 0xd7;

// Lista blanca: solo lo que hace falta para decodificar (DHT, DAC, SOS, DQT, DRI y los SOF).
const DECODE = new Set([0xc4, 0xcc, 0xda, 0xdb, 0xdd, ...SOF]);

// `len` es el largo del segmento. Todo lo que no está acá (EXIF/GPS, XMP, IPTC, COM, JPGn…) se descarta.
function keepSegment(marker: number, bytes: Uint8Array, data: number, len: number): boolean {
  if (marker === 0xe0) return len === 16 && startsWith(bytes, data, 'JFIF\0'); // JFIF sin miniatura (podría traer EXIF)
  if (marker === 0xee) return len === 14 && startsWith(bytes, data, 'Adobe'); // APP14: dice si el color es YCbCr o RGB
  if (marker === 0xe2) return startsWith(bytes, data, 'ICC_PROFILE\0'); // perfil de color: sin él cambian los colores
  return DECODE.has(marker);
}

/**
 * Devuelve un JPEG nuevo sin metadatos. Los datos comprimidos de cada barrido se copian tal cual y se corta
 * en el EOI: lo que venga pegado después (p. ej. imágenes MPF del iPhone, con su propio EXIF) no se guarda.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  // El tope primero: así recorrer el archivo nunca cuesta más de 300 KB (lo del canvas pesa mucho menos).
  if (bytes.length > MAX_BYTES) throw new JpegRejected('too_big');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    throw new JpegRejected('not_jpeg');

  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new JpegRejected('corrupt');
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // relleno
      continue;
    }
    if (marker === 0xd9) {
      parts.push(bytes.subarray(at, at + 2));
      const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
      }
      return out;
    }
    if (isRst(marker) || marker === 0x01) {
      at += 2; // sueltos fuera de un barrido no llevan datos
      continue;
    }
    if (at + 4 > bytes.length) throw new JpegRejected('corrupt');
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (end < at + 4 || end > bytes.length) throw new JpegRejected('corrupt');
    if (keepSegment(marker, bytes, at + 4, end - at - 2)) parts.push(bytes.subarray(at, end));
    at = end;

    if (marker === 0xda) {
      // Datos comprimidos: un 0xFF ahí adentro va seguido de 00 (byte escapado) o de un RST; lo demás es el próximo marcador.
      let next = at;
      while (next + 1 < bytes.length && !(bytes[next] === 0xff && bytes[next + 1] !== 0 && !isRst(bytes[next + 1]!))) {
        next += 1;
      }
      if (next + 1 >= bytes.length) throw new JpegRejected('corrupt');
      parts.push(bytes.subarray(at, next));
      at = next;
    }
  }
  throw new JpegRejected('corrupt'); // se terminó el archivo sin EOI
}

export function inspectJpeg(bytes: Uint8Array): JpegInfo {
  if (bytes.length > MAX_BYTES) throw new JpegRejected('too_big');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    throw new JpegRejected('not_jpeg');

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
    if (isRst(marker) || marker === 0x01) {
      at += 2;
      continue;
    }
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2 || at + 2 + length > bytes.length) throw new JpegRejected('corrupt');
    const data = at + 4;

    // Red de seguridad: después de stripJpegMetadata no debería dispararse nunca.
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
