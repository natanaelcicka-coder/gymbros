'use client';

import { Button } from '@gymbros/ui';

export function PrintButton() {
  return (
    <Button type="button" variant="brand" onClick={() => window.print()}>
      Imprimir
    </Button>
  );
}
