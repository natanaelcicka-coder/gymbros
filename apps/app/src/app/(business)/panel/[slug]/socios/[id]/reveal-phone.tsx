'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button } from '@gymbros/ui';
import { whatsappUrl } from '@/lib/whatsapp';
import { revealPhoneAction } from '@/server/actions/members';

/** El teléfono completo se muestra 30 segundos y se vuelve a ocultar (T16). */
export function RevealPhone({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!phone) return;
    const timer = setTimeout(() => setPhone(null), 30_000);
    return () => clearTimeout(timer);
  }, [phone]);

  function reveal() {
    setError(null);
    startTransition(async () => {
      const result = await revealPhoneAction(gymId, memberId);
      if (result.error) setError(result.error);
      else setPhone(result.phone ?? null);
    });
  }

  if (phone) {
    const whatsapp = whatsappUrl(phone);
    return (
      <span className="grid w-full gap-2">
        <span className="font-mono text-base">{phone}</span>
        <span className="flex flex-wrap items-center gap-2">
          {whatsapp && (
            <Button
              asChild
              size="sm"
              className="rounded-full bg-[#25d366] font-semibold text-[#0b2e17] hover:bg-[#25d366]/85"
            >
              <a href={whatsapp} target="_blank" rel="noreferrer">
                <WhatsappIcon />
                Escribir por WhatsApp
              </a>
            </Button>
          )}
          {/* Los fijos no tienen WhatsApp: llamar queda como segunda opción. */}
          <a
            className="inline-flex min-h-9 items-center px-2 text-sm underline underline-offset-4"
            href={`tel:${phone}`}
          >
            Llamar
          </a>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPhone(null)}>
            Ocultar
          </Button>
        </span>
        <span className="text-xs text-muted-foreground">Se oculta solo en 30 s</span>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={reveal} disabled={pending}>
        {pending ? 'Buscando…' : 'Ver teléfono completo'}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

// Dibujado acá: lucide no trae marcas.
function WhatsappIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="currentColor">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}
