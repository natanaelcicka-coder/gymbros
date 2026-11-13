'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { CopyButton } from '@/components/copy-button';
import { createMemberInviteAction, type InviteState } from '@/server/actions/invites';

const initial: InviteState = {};

/** Invitación personal para que el socio se vincule a su ficha (T17). */
export function MemberInvite({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [state, action, pending] = useActionState(createMemberInviteAction, initial);

  return (
    <div className="grid gap-2">
      <form action={action} className="w-fit">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="memberId" value={memberId} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? 'Generando…' : 'Invitar a la app'}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && state.path && (
        <div className="grid gap-3 rounded-lg border p-3">
          <p className="text-sm" role="status">
            {state.emailed
              ? 'Le mandamos la invitación por email. También podés mostrarle el QR o mandarle el link.'
              : 'Que escanee este código o mandale el link.'}{' '}
            Vence en 7 días y sirve una sola vez.
          </p>
          {state.qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={state.qr} alt="Código QR de la invitación" width={220} height={220} />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={state.path} />
            {state.whatsapp && (
              <Button asChild variant="outline">
                <a href={state.whatsapp} target="_blank" rel="noopener noreferrer">
                  Compartir por WhatsApp
                </a>
              </Button>
            )}
          </div>
          <code className="break-all font-mono text-xs">{state.path}</code>
        </div>
      )}
    </div>
  );
}
