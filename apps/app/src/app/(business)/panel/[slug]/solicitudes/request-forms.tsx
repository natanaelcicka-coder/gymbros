'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { createJoinLinkAction, resolveJoinRequestAction, type InviteState } from '@/server/actions/invites';
import type { Suggestion } from './suggestions';

const initial: InviteState = {};

/** QR imprimible del gimnasio (T17). */
export function GymJoinQr({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, action, pending] = useActionState(createJoinLinkAction, initial);
  return (
    <div className="grid gap-2">
      <form action={action} className="w-fit">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="slug" value={slug} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? 'Generando…' : 'Generar QR del gimnasio'}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && state.qr && (
        <div className="grid gap-1">
          <p className="text-sm">Imprimilo y pegalo en la recepción. El anterior deja de funcionar.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={state.qr} alt="QR del gimnasio" width={260} height={260} />
          <code className="break-all font-mono text-xs">{state.path}</code>
        </div>
      )}
    </div>
  );
}

export function JoinRequestRow({
  gymId,
  slug,
  requestId,
  name,
  phoneHint,
  suggestions,
}: {
  gymId: string;
  slug: string;
  requestId: string;
  name: string;
  phoneHint: string | null;
  suggestions: Suggestion[];
}) {
  const [state, action, pending] = useActionState(resolveJoinRequestAction, initial);

  return (
    <li className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{name}</span>
        {phoneHint && <span className="text-muted-foreground">•••• {phoneHint}</span>}
      </div>
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="requestId" value={requestId} />
        <div className="grid gap-1">
          <label htmlFor={`link-${requestId}`} className="text-xs text-muted-foreground">
            Vincular a una ficha existente (opcional)
          </label>
          <select
            id={`link-${requestId}`}
            name="linkMemberId"
            defaultValue=""
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="">Crear ficha nueva</option>
            {suggestions.map((suggestion) => (
              <option key={suggestion.gym_member_id} value={suggestion.gym_member_id}>
                {suggestion.display_name}
                {suggestion.same_phone && ' (mismo teléfono)'}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" name="action" value="approve" disabled={pending}>
          Aprobar
        </Button>
        <Button type="submit" name="action" value="reject" variant="outline" disabled={pending}>
          Rechazar
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </li>
  );
}
