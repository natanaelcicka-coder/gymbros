'use client';

import type { ReactNode } from 'react';
import { unsubscribePush } from '@/lib/push';

/** Todos los "Cerrar sesión": antes de salir, este navegador deja de recibir los avisos de la cuenta. */
export function SignOutForm({
  action,
  className,
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      className={className}
      action={async (formData) => {
        const endpoint = await unsubscribePush();
        if (endpoint) formData.set('pushEndpoint', endpoint);
        await action(formData);
      }}
    >
      {children}
    </form>
  );
}
