'use client';

import { useActionState, useState } from 'react';
import { recordMedicalAction, type MedicalState } from '@/server/actions/medical';

const initial: MedicalState = {};

// El mismo tope que MAX_FILE_BYTES en server/actions/medical.ts: más grande, Vercel corta el envío con un 413.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** Registro del apto físico (T36): vencimiento y, si hay, el archivo cifrado. */
export function MedicalForm({ gymId, memberId }: { gymId: string; memberId: string }) {
  // Sin el catch, un corte de red tira la pantalla a error.tsx y se pierde lo cargado.
  const [state, action, pending] = useActionState(
    (prev: MedicalState, formData: FormData) =>
      // atajo: sin clave de idempotencia, un reintento tras una respuesta perdida puede duplicar el apto (solo historial, sin plata); sumarla si pasa seguido.
      recordMedicalAction(prev, formData).catch((): MedicalState => ({ error: 'Sin conexión. Probá de nuevo.' })),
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
          onChange={(event) => setTooBig((event.currentTarget.files?.[0]?.size ?? 0) > MAX_FILE_BYTES)}
          className="h-8 max-w-56 text-sm"
        />
      </label>
      <button type="submit" disabled={pending || tooBig} className="h-8 rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : 'Registrar apto'}
      </button>
      <p id={hintId} className="basis-full text-xs text-muted-foreground">
        PDF, JPG o PNG hasta 4 MB. Se guarda cifrado.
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
