'use client';

import { useActionState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { resolveJoinRequestAction, type InviteState } from '@/server/actions/invites';
import type { Suggestion } from './suggestions';

const initial: InviteState = {};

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
  const samePhone = suggestions.some((suggestion) => suggestion.same_phone);
  const warningId = `same-phone-${requestId}`;

  return (
    <li className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{name}</span>
        {phoneHint && <span className="text-muted-foreground">•••• {phoneHint}</span>}
      </div>
      {/* El teléfono del pedido lo escribe quien pide entrar: alcanza con saber el número de otro para que coincida. */}
      {samePhone && (
        <p id={warningId} className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <span>
            Que el teléfono coincida con una ficha no prueba que sea la misma persona: lo escribió quien pide entrar y
            nadie lo verificó. Vinculala solo si la reconocés; si no, mandale a esa ficha su invitación personal desde
            «Invitar a la app».
          </span>
        </p>
      )}
      <form action={action} onSubmit={keepFormValues(action)} className="flex flex-wrap items-end gap-2">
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
            aria-describedby={samePhone ? warningId : undefined}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="">Crear ficha nueva</option>
            {suggestions.map((suggestion) => (
              <option key={suggestion.gym_member_id} value={suggestion.gym_member_id}>
                {suggestion.display_name}
                {suggestion.same_phone && ' · mismo teléfono, sin verificar'}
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
