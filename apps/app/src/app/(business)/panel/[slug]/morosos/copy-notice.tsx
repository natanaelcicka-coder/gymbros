'use client';

import { useState } from 'react';

/** Copia el aviso al portapapeles para pegarlo en WhatsApp (05 §2.6). */
export function CopyNotice({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className="rounded-md border px-2.5 py-1 text-xs"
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
