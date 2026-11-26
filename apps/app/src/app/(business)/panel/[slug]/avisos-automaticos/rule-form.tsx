'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { saveAutoRuleAction, type AutoRuleState } from '@/server/actions/auto-rules';

const initial: AutoRuleState = {};

type Props = {
  gymId: string;
  rule: 'inactive' | 'welcome';
  enabled: boolean;
  days: number;
  message: string;
  before: string;
  after: string;
};

/** Una regla: interruptor, días y texto. La vista previa usa un nombre de ejemplo (sin dinero). */
export function RuleForm({ gymId, rule, enabled, days, message, before, after }: Props) {
  const [state, action, pending] = useActionState(saveAutoRuleAction, initial);
  const [text, setText] = useState(message);
  const [dayCount, setDayCount] = useState(String(days));
  const id = (name: string) => `${rule}-${name}`;
  const preview = text
    .replaceAll('{nombre}', 'Martina')
    .replaceAll('{dias}', dayCount || '…')
    .trim();

  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-4">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="rule" value={rule} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4" />
        Activada
      </label>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Label htmlFor={id('days')}>{before}</Label>
        <Input
          id={id('days')}
          name="days"
          type="number"
          min={3}
          max={90}
          required
          value={dayCount}
          onChange={(event) => setDayCount(event.target.value)}
          aria-describedby={id('days-after')}
          className="w-20"
        />
        <span id={id('days-after')}>{after}</span>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id('message')}>Mensaje</Label>
        <textarea
          id={id('message')}
          name="message"
          required
          minLength={10}
          maxLength={280}
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby={id('help')}
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
        />
        <p id={id('help')} className="text-xs text-muted-foreground">
          Podés usar {'{nombre}'} y {'{dias}'}. No escribas montos, datos de salud ni links.
        </p>
      </div>
      <div className="rounded-lg border p-3 text-sm">
        <p className="mb-1 text-xs text-muted-foreground">Así lo ve el socio:</p>
        <p className="whitespace-pre-wrap break-words">{preview}</p>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : state.ok ? (
        <p role="status" className="text-sm text-success">
          Guardado.
        </p>
      ) : null}
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}
