'use client';

import { useState } from 'react';
import { Button } from '@gymbros/ui';

/** Copia un texto al portapapeles y lo confirma en un role=status (lo leen los lectores de pantalla). */
export function CopyButton({
  text,
  label = 'Copiar link',
  copied = 'Link copiado.',
  className,
}: {
  text: string;
  label?: string;
  copied?: string;
  className?: string;
}) {
  const [status, setStatus] = useState('');

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className={className}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus(copied);
          } catch {
            setStatus('No pudimos copiar. Seleccioná el texto y copialo a mano.');
          }
          setTimeout(() => setStatus(''), 3000);
        }}
      >
        {label}
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {status}
      </span>
    </span>
  );
}
