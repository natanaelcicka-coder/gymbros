/** Cuadrado a recortar, en píxeles de la imagen original. */
export type SquareArea = { x: number; y: number; size: number };

/**
 * Encuadre de una imagen w×h en un visor cuadrado de lado `view`: con zoom 1 la imagen cubre el visor; `ox`/`oy` es
 * dónde queda su esquina (≤ 0). Devuelve el corrimiento ya ajustado para no dejar bordes vacíos y el recorte.
 */
export function frameSquare(w: number, h: number, view: number, zoom: number, ox: number, oy: number) {
  const scale = (view / Math.min(w, h)) * zoom;
  const clamp = (v: number, size: number) => Math.min(0, Math.max(view - size * scale, v));
  const x = clamp(ox, w);
  const y = clamp(oy, h);
  return {
    scale,
    ox: x,
    oy: y,
    area: { x: (0 - x) / scale, y: (0 - y) / scale, size: view / scale } satisfies SquareArea,
  };
}

/**
 * Solo en el navegador. Recorta al centro y re-codifica una imagen con <canvas>: se pierde el EXIF de la foto
 * original (y la ubicación GPS) y pesa poco. Safari igual le agrega un EXIF chico propio (tamaño y espacio de
 * color), que el servidor saca con stripJpegMetadata. Lo usan la foto de perfil y el logo.
 */
export async function toSquareJpeg(file: File, side = 512, area?: SquareArea): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  // Sin recorte elegido, el cuadrado más grande del centro.
  const crop = area?.size ?? Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round(Math.min(side, crop));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.fillStyle = '#ffffff'; // los PNG con fondo transparente quedan en blanco y no en negro
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    bitmap,
    area?.x ?? (bitmap.width - crop) / 2,
    area?.y ?? (bitmap.height - crop) / 2,
    crop,
    crop,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/jpeg', 0.85),
  );
}
