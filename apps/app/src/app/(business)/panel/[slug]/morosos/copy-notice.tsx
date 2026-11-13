'use client';

import { useState } from 'react';

/** Copia el aviso al portapapeles para pegarlo en WhatsApp (05 §2.6). */
export function CopyNotice({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  // En las tarjetas del celular es un botón de 44 px; desde md, el chiquito de la tabla.
  return (
    <button
      type="button"
      className="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs max-md:h-11 max-md:rounded-full max-md:bg-background max-md:text-sm max-md:font-medium"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // atajo: sin permiso de portapapeles no hay plan B; el aviso se puede leer en pantalla.
        }
      }}
    >
      {copied ? 'Copiado ✓' : 'Copiar aviso'}
    </button>
  );
}
