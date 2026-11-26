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

/** Tamaño de una imagen w×h achicada para que su lado mayor no pase de `max`. Nunca la agranda. */
export function fitWithin(w: number, h: number, max: number) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Dibuja un rectángulo del bitmap en un <canvas> de width×height y lo devuelve como JPEG. Cierra el bitmap. */
function drawJpeg(bitmap: ImageBitmap, sx: number, sy: number, sw: number, sh: number, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.fillStyle = '#ffffff'; // los PNG con fondo transparente quedan en blanco y no en negro
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/jpeg', 0.85),
  );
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
  const out = Math.round(Math.min(side, crop));
  return drawJpeg(
    bitmap,
    area?.x ?? (bitmap.width - crop) / 2,
    area?.y ?? (bitmap.height - crop) / 2,
    crop,
    crop,
    out,
    out,
  );
}

/**
 * Solo en el navegador. Achica una imagen entera (sin recortarla) a `maxSide` de lado mayor, en JPEG, y de paso
 * pierde el EXIF. Lo usa la foto del apto físico: la de un celular pesa varios MB y a 1.600 px se lee igual.
 */
export async function toFittedJpeg(file: File, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
  return drawJpeg(bitmap, 0, 0, bitmap.width, bitmap.height, width, height);
}
