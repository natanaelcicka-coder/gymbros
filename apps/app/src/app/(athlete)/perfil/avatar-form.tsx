'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button } from '@gymbros/ui';
import { Avatar } from '@/components/avatar';
import { removeAvatarAction, uploadAvatarAction, type AvatarState } from '@/server/actions/avatar';

const initial: AvatarState = {};
const SIDE = 512;

/**
 * Recorta al centro y re-codifica la foto con <canvas>: el JPEG que sale no trae EXIF (ni la ubicación GPS)
 * y pesa poco. El servidor lo vuelve a revisar igual.
 */
async function toSquareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(SIDE, side);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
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

export function AvatarForm({ name, url }: { name: string; url: string | null }) {
  const [uploadState, upload, uploading] = useActionState(uploadAvatarAction, initial);
  const [removeState, remove, removing] = useActionState(removeAvatarAction, initial);
  const [preview, setPreview] = useState<{ blob: Blob; url: string; sent: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  // Guardada la foto, la vista previa se oculta y queda la que viene del servidor.
  const pending = preview && !(preview.sent && uploadState.ok && !uploading) ? preview : null;

  async function choose(file: File | undefined) {
    setProblem(null);
    if (!file) return;
    try {
      const blob = await toSquareJpeg(file);
      setPreview({ blob, url: URL.createObjectURL(blob), sent: false });
    } catch {
      setProblem('No pudimos abrir esa imagen. Probá con otra.');
    }
  }

  const message = problem ?? uploadState.error ?? removeState.error;
  const done = uploadState.ok ?? removeState.ok;

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-4">
        <Avatar name={name} url={pending?.url ?? url} className="size-20 text-xl" />
        <div className="grid gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            id="avatar-file"
            onChange={(event) => void choose(event.target.files?.[0])}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            {url ? 'Cambiar foto' : 'Subir foto'}
          </Button>
          {url && !pending && (
            <form action={remove}>
              <Button type="submit" variant="ghost" size="sm" disabled={removing}>
                {removing ? 'Quitando…' : 'Quitar foto'}
              </Button>
            </form>
          )}
        </div>
      </div>

      {pending && (
        <form
          action={(formData) => {
            formData.set('photo', new File([pending.blob], 'foto.jpg', { type: 'image/jpeg' }));
            setPreview({ ...pending, sent: true });
            upload(formData);
          }}
          className="flex flex-wrap gap-2"
        >
          <Button type="submit" size="sm" disabled={uploading}>
            {uploading ? 'Guardando…' : 'Guardar esta foto'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPreview(null)}>
            Cancelar
          </Button>
        </form>
      )}

      <p className="text-sm text-muted-foreground">
        Es opcional. La ven vos y la recepción de tus gimnasios, para reconocerte al entrar. Se recorta cuadrada y se
        le borran los datos ocultos de la foto (como la ubicación).
      </p>
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      {done && !message && <p className="text-sm text-success">{done}</p>}
    </div>
  );
}
