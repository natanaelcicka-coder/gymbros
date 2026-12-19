'use client';

import { useActionState } from 'react';
import { Button, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { requestJoinByHandleAction, type PublicState } from '@/server/actions/gym-public';

const initial: PublicState = {};

export function JoinFromSearch({ slug, gymName }: { slug: string; gymName: string }) {
  const [state, action, pending] = useActionState(requestJoinByHandleAction, initial);

  if (state.ok) {
    return (
      <p role="status" className="text-sm">
        {state.ok}
      </p>
    );
  }

  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-3 border-t pt-4">
      <input type="hidden" name="slug" value={slug} />
      <Label className="items-start gap-3 text-sm font-normal leading-relaxed">
        <input name="sharePhone" type="checkbox" defaultChecked className="mt-0.5 size-4 shrink-0" />
        <span>Compartir mi teléfono con {gymName} (sirve para que te encuentren si ya tenés ficha)</span>
      </Label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Enviando…' : 'Pedir unirme'}
      </Button>
    </form>
  );
}
