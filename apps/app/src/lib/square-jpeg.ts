/**
 * Solo en el navegador. Recorta al centro y re-codifica una imagen con <canvas>: el JPEG que sale no trae
 * EXIF (ni la ubicación GPS) y pesa poco. Lo usan la foto de perfil y el logo; el servidor lo vuelve a revisar.
 */
export async function toSquareJpeg(file: File, side = 512): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const crop = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(side, crop);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.fillStyle = '#ffffff'; // los PNG con fondo transparente quedan en blanco y no en negro
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    bitmap,
    (bitmap.width - crop) / 2,
    (bitmap.height - crop) / 2,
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
