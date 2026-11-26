'use client';

import { Button } from '@gymbros/ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { useFormAction } from '@/lib/use-form-action';
import { saveOptionAction, type RoadmapState } from '@/server/actions/roadmap';

const initial: RoadmapState = {};
const field =
  'h-10 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-sm outline-none transition-shadow focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelClass = 'grid gap-1.5 text-sm font-semibold';

/** Crear (sin option) o editar una opción. */
export function OptionForm({
  option,
}: {
  option?: { option_id: string; title: string; description: string | null; active: boolean };
}) {
  const [state, form, pending] = useFormAction(saveOptionAction, initial);
  // Ids únicos por fila: hay un formulario por opción en la misma página.
  const helpId = `option-help-${option?.option_id ?? 'nueva'}`;
  return (
    <form {...form} className="grid gap-3">
      {option && <input type="hidden" name="id" value={option.option_id} />}
      <label className={labelClass}>
        Título
        <input
          name="title"
          required
          minLength={3}
          maxLength={80}
          defaultValue={option?.title}
          aria-describedby={helpId}
          className={field}
        />
        <span id={helpId} className="text-xs font-normal text-muted-foreground">
          De 3 a 80 caracteres. El dueño lo ve tal cual.
        </span>
      </label>
      <label className={labelClass}>
        Descripción (opcional)
        <textarea
          name="description"
          maxLength={240}
          rows={2}
          defaultValue={option?.description ?? ''}
          className={`${field} h-auto py-2`}
        />
      </label>
      <label className="flex items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" name="active" defaultChecked={option?.active ?? true} className="size-4 accent-brand" />
        Activa (los dueños la ven y la pueden votar)
      </label>
      <label className={labelClass}>
        Motivo
        <input name="reason" required minLength={5} maxLength={500} placeholder="Queda en la auditoría" className={field} />
      </label>
      <Button type="submit" disabled={pending} className="h-10 w-fit rounded-full px-5 font-semibold">
        {pending ? 'Guardando…' : option ? 'Guardar opción' : 'Crear opción'}
      </Button>
      {state.error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm font-medium text-destructive">
          <DangerIcon className="mt-px size-4" />
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-start gap-1.5 text-sm font-semibold text-success">
          <OkIcon className="mt-px size-4" />
          {state.ok}
        </p>
      )}
    </form>
  );
}
