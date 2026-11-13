'use client';

import { useActionState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { voteAction, type VoteState } from '@/server/actions/roadmap';

const initial: VoteState = {};

/** "Votar", o "Votada" deshabilitado (ícono + texto). Sin votos libres, se deshabilita igual. */
export function VoteButton({
  gymId,
  optionId,
  title,
  voted,
  disabled,
}: {
  gymId: string;
  optionId: string;
  title: string;
  voted: boolean;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(voteAction, initial);
  if (voted) {
    return (
      <Button variant="outline" size="sm" disabled className="w-fit">
        <Check aria-hidden className="size-4" />
        Votada
      </Button>
    );
  }
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="optionId" value={optionId} />
      <Button type="submit" size="sm" disabled={disabled || pending} className="w-fit" aria-label={`Votar: ${title}`}>
        {pending ? 'Votando…' : 'Votar'}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
