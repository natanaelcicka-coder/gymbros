'use client';

import { useState } from 'react';

/** Copia el aviso al portapapeles para pegarlo en WhatsApp (05 §2.6). */
export function CopyNotice({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  // En la lista del celular es una pastilla de 44 px; desde md, el chiquito de la tabla.
  return (
    <button
      type="button"
      className="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs max-md:min-h-11 max-md:outline-none max-md:focus-visible:ring-2 max-md:focus-visible:ring-ring max-md:rounded-full max-md:bg-card max-md:text-sm max-md:font-semibold"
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
