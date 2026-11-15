'use client';

import type * as React from 'react';
import { Button } from '@gymbros/ui';

/** Abre la ventana de impresión del navegador; ahí también está "Guardar como PDF". */
export function PrintButton({ children = 'Imprimir' }: { children?: React.ReactNode }) {
  return (
    <Button type="button" variant="brand" onClick={() => window.print()}>
      {children}
    </Button>
  );
}
