'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { Button } from '@gymbros/ui';
import { Avatar } from '@/components/avatar';
import { toSquareJpeg } from '@/lib/square-jpeg';
import { removeAvatarAction, uploadAvatarAction, type AvatarState } from '@/server/actions/avatar';
import { AvatarCropper } from './avatar-cropper';

const initial: AvatarState = {};

export function AvatarForm({ name, url }: { name: string; url: string | null }) {
  const [uploadState, upload, uploading] = useActionState(uploadAvatarAction, initial);
  const [removeState, remove, removing] = useActionState(removeAvatarAction, initial);
  // La foto elegida, mientras se encuadra. Se cierra al guardarla o al cancelar.
  // sentFrom: el estado de la subida al mandarla, para saber cuándo terminó esta (y no una anterior).
  const [picked, setPicked] = useState<{ file: File; url: string; sentFrom?: AvatarState } | null>(null);
  const [cropping, setCropping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pickedUrl = picked?.url;
  useEffect(() => {
    if (!pickedUrl) return;
    return () => URL.revokeObjectURL(pickedUrl);
  }, [pickedUrl]);
  // Guardada la foto, el visor se cierra y queda la que viene del servidor.
  const saved = !!picked?.sentFrom && uploadState !== picked.sentFrom && !!uploadState.ok && !uploading;
  const open = saved ? null : picked;

  function choose(file: File | undefined) {
    setProblem(null);
    if (inputRef.current) inputRef.current.value = ''; // elegir la misma foto otra vez vuelve a abrir el visor
    if (!file) return;
    if (!file.type.startsWith('image/')) return setProblem('Ese archivo no es una imagen. Probá con otra.');
    setPicked({ file, url: URL.createObjectURL(file) });
  }

  const message = problem ?? uploadState.error ?? removeState.error;
  const done = uploadState.ok ?? removeState.ok;
  const busy = cropping || uploading;

  return (
    <div className="grid gap-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        id="avatar-file"
        aria-label="Elegir foto de perfil"
        // Se abre con el botón: fuera del orden del tabulador para no pasar dos veces.
        tabIndex={-1}
        onChange={(event) => choose(event.target.files?.[0])}
      />

      {open ? (
        <AvatarCropper src={open.url}>
          {(area) => (
            <form
              className="flex flex-wrap justify-center gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!area) return;
                setProblem(null);
                setCropping(true);
                try {
                  const blob = await toSquareJpeg(open.file, 512, area);
                  const formData = new FormData();
                  formData.set('photo', new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
                  setPicked({ ...open, sentFrom: uploadState });
                  // Después de un await el envío tiene que volver a una transición (React 19).
                  startTransition(() => upload(formData));
                } catch {
                  setProblem('No pudimos abrir esa imagen. Probá con otra.');
                } finally {
                  setCropping(false);
                }
              }}
            >
              <Button type="submit" size="sm" disabled={!area || busy}>
                {busy ? 'Guardando…' : 'Guardar esta foto'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
              >
                Elegir otra
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)} disabled={busy}>
                Cancelar
              </Button>
            </form>
          )}
        </AvatarCropper>
      ) : (
        <div className="flex items-center gap-4">
          <Avatar name={name} url={url} className="size-20 text-xl" />
          <div className="grid gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
              {url ? 'Cambiar foto' : 'Subir foto'}
            </Button>
            {url && (
              <form action={remove}>
                <Button type="submit" variant="ghost" size="sm" disabled={removing}>
                  {removing ? 'Quitando…' : 'Quitar foto'}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        Es opcional. La ven vos y la recepción de tus gimnasios, para reconocerte al entrar. Movela y agrandala hasta
        que tu cara quede en el círculo. Se le borran los datos ocultos de la foto (como la ubicación).
      </p>
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      {done && !message && !open && (
        <p role="status" className="text-sm text-success">
          {done}
        </p>
      )}
    </div>
  );
}
