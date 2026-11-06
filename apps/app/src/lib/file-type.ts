// Tipo real de un archivo por sus primeros bytes. La extensión y el Content-Type
// que manda el navegador no sirven: un .exe renombrado a .pdf los pasa igual.
export type FileKind = 'pdf' | 'jpeg' | 'png';

export const FILE_MIME: Record<FileKind, string> = {
  pdf: 'application/pdf',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF
const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return bytes.length >= signature.length && signature.every((byte, i) => bytes[i] === byte);
}

/** La spec de PDF permite basura antes de %PDF: se busca en el primer KB. */
function contains(bytes: Uint8Array, signature: number[]): boolean {
  for (let i = 0; i + signature.length <= bytes.length; i++) {
    if (signature.every((byte, j) => bytes[i + j] === byte)) return true;
  }
  return false;
}

export function sniffFileKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, JPEG)) return 'jpeg';
  if (startsWith(bytes, PNG)) return 'png';
  if (contains(bytes.subarray(0, 1024), PDF)) return 'pdf';
  return null;
}
