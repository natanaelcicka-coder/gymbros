'use client';

import { useActionState, useState } from 'react';
import { toFittedJpeg } from '@/lib/square-jpeg';
import { recordMedicalAction, type MedicalState } from '@/server/actions/medical';

const initial: MedicalState = {};

// El mismo tope que MAX_FILE_BYTES en server/actions/medical.ts: más grande, Vercel corta el envío con un 413.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

const isImage = (file: File) => file.type.startsWith('image/');

/** La foto de un celular pesa varios MB y el espacio de Storage es de todos los gimnasios: se sube achicada. */
async function shrinkPhoto(file: File): Promise<File> {
  if (!isImage(file)) return file;
  try {
    const blob = await toFittedJpeg(file);
    return blob.size < file.size ? new File([blob], 'apto.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file; // si el navegador no la pudo leer va como está: el servidor valida tipo y tamaño
  }
}

/** Registro del apto físico (T36): vencimiento y, si hay, el archivo cifrado. */
export function MedicalForm({ gymId, memberId }: { gymId: string; memberId: string }) {
  // Sin el catch, un corte de red tira la pantalla a error.tsx y se pierde lo cargado.
  const [state, action, pending] = useActionState(
    async (prev: MedicalState, formData: FormData): Promise<MedicalState> => {
      const file = formData.get('file');
      if (file instanceof File && file.size > 0) {
        const ready = await shrinkPhoto(file);
        if (ready.size > MAX_FILE_BYTES) return { error: 'El archivo no puede pesar más de 4 MB.' };
        formData.set('file', ready);
      }
      // atajo: sin clave de idempotencia, un reintento tras una respuesta perdida puede duplicar el apto (solo historial, sin plata); sumarla si pasa seguido.
      return recordMedicalAction(prev, formData).catch((): MedicalState => ({
        error: 'Sin conexión. Probá de nuevo.',
      }));
    },
    initial,
  );
  const [tooBig, setTooBig] = useState(false);
  const hintId = `medical-hint-${memberId}`;

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="memberId" value={memberId} />
      <label className="grid gap-1 text-sm">
        Emitido
        <input type="date" name="issuedOn" className="h-8 rounded-md border px-2 text-sm" />
      </label>
      <label className="grid gap-1 text-sm">
        Vence
        <input type="date" name="expiresOn" required className="h-8 rounded-md border px-2 text-sm" />
      </label>
      <label className="grid gap-1 text-sm">
        Archivo
        <input
          type="file"
          name="file"
          accept="application/pdf,image/jpeg,image/png"
          aria-describedby={hintId}
          aria-invalid={tooBig || undefined}
          onChange={(event) => {
            // Una foto se achica al guardar, así que su peso de ahora no dice nada: el tope se mira en los PDF.
            const file = event.currentTarget.files?.[0];
            setTooBig(!!file && !isImage(file) && file.size > MAX_FILE_BYTES);
          }}
          className="h-8 max-w-56 text-sm"
        />
      </label>
      <button type="submit" disabled={pending || tooBig} className="h-8 rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : 'Registrar apto'}
      </button>
      <p id={hintId} className="basis-full text-xs text-muted-foreground">
        PDF de hasta 4 MB, o una foto (JPG o PNG): la achicamos antes de subirla. Se guarda cifrado.
      </p>
      {tooBig && (
        <p role="alert" className="basis-full text-sm text-destructive">
          El archivo no puede pesar más de 4 MB.
        </p>
      )}
      {state.error && !tooBig && (
        <p role="alert" className="basis-full text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && <p className="basis-full text-sm text-success">Apto registrado.</p>}
    </form>
  );
}
