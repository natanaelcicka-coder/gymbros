'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button } from '@gymbros/ui';
import { movePlanMembersAction, planRowAction, type MoveState, type PlanState } from '@/server/actions/plans';

type Plan = { id: string; name: string; description: string | null; active: boolean };
type Target = { id: string; name: string; price: string | null };

export function PlanRowActions({
  gymId,
  slug,
  plan,
  inUse,
  activeMembers,
  targets,
}: {
  gymId: string;
  slug: string;
  plan: Plan;
  inUse: boolean;
  activeMembers: number;
  targets: Target[];
}) {
  const [state, action, pending] = useActionState<PlanState, FormData>(planRowAction, {});
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  const [moveState, moveAction, movePending] = useActionState<MoveState, FormData>(movePlanMembersAction, {});
  // El paso queda abierto mientras no llegue una respuesta nueva; con error sigue abierto para corregir.
  const [openFor, setOpenFor] = useState<MoveState | null>(null);
  const moving = openFor !== null && (openFor === moveState || !!moveState.error);
  const [toPlanId, setToPlanId] = useState('');
  const target = targets.find((t) => t.id === toPlanId);
  const selectRef = useRef<HTMLSelectElement>(null);
  const moveRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const moveOpened = useRef(false);

  // Al abrir, el foco va al selector; al cerrar, vuelve al botón (o al resultado si el botón ya no está).
  useEffect(() => {
    if (moving) {
      moveOpened.current = true;
      selectRef.current?.focus();
    } else if (moveOpened.current) {
      (moveRef.current ?? statusRef.current)?.focus();
    }
  }, [moving]);

  // El botón que se toca desaparece: el foco va a "Sí, borrar" y, al cancelar, vuelve a "Borrar".
  useEffect(() => {
    if (confirming) {
      opened.current = true;
      confirmRef.current?.focus();
    } else if (opened.current) {
      deleteRef.current?.focus();
    }
  }, [confirming]);

  const hidden = (
    <>
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="planId" value={plan.id} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="name" value={plan.name} />
      <input type="hidden" name="description" value={plan.description ?? ''} />
    </>
  );

  return (
    <div className="grid justify-items-end gap-1">
      {confirming ? (
        <form
          action={action}
          aria-labelledby={`delete-${plan.id}`}
          className="flex flex-wrap items-center justify-end gap-2"
        >
          {hidden}
          <input type="hidden" name="intent" value="delete" />
          <span id={`delete-${plan.id}`} className="text-xs">
            ¿Borrar «{plan.name}»? No se puede deshacer.
          </span>
          <Button
            ref={confirmRef}
            type="submit"
            size="sm"
            variant="destructive"
            disabled={pending}
            aria-describedby={`delete-${plan.id}`}
          >
            {pending ? 'Borrando…' : 'Sí, borrar'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
        </form>
      ) : moving ? (
        <form
          action={moveAction}
          aria-labelledby={`move-${plan.id}`}
          className="grid max-w-xs justify-items-end gap-2 text-right"
        >
          {hidden}
          <label id={`move-${plan.id}`} htmlFor={`move-to-${plan.id}`} className="text-xs font-medium">
            Pasar los socios de «{plan.name}» a
          </label>
          <select
            ref={selectRef}
            id={`move-to-${plan.id}`}
            name="toPlanId"
            value={toPlanId}
            onChange={(e) => setToPlanId(e.target.value)}
            required
            className="h-9 w-full rounded-md border bg-background px-3"
          >
            <option value="" disabled>
              Elegí el plan
            </option>
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {target && (
            <p id={`move-summary-${plan.id}`} className="text-xs">
              Vas a pasar {activeMembers} {activeMembers === 1 ? 'socio activo' : 'socios activos'} de «{plan.name}» a «
              {target.name}»{target.price ? ` (${target.price})` : ''}. Rige desde la próxima cuota de cada uno. Les
              avisamos por la app y por mail.
            </p>
          )}
          {moveState.error && openFor !== moveState && (
            <p role="alert" className="text-xs text-destructive">
              {moveState.error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={!target || movePending}
              aria-describedby={target ? `move-summary-${plan.id}` : undefined}
            >
              {movePending ? 'Pasando…' : 'Confirmar'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setOpenFor(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        // En una sola línea: si se parten, cada fila cambia de alto según el ancho de la columna.
        <div className="flex justify-end gap-2 whitespace-nowrap">
          {activeMembers > 0 && targets.length > 0 && (
            <Button
              ref={moveRef}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOpenFor(moveState)}
              // El nombre empieza con el texto visible (WCAG 2.5.3) y suma el plan para distinguir las filas.
              aria-label={`Pasar socios a otro plan: ${plan.name}`}
            >
              Pasar socios a otro plan
            </Button>
          )}
          <form action={action}>
            {hidden}
            <input type="hidden" name="intent" value={plan.active ? 'deactivate' : 'activate'} />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={pending}
              aria-label={`${plan.active ? 'Desactivar' : 'Activar'} el plan ${plan.name}`}
            >
              {plan.active ? 'Desactivar' : 'Activar'}
            </Button>
          </form>
          {!inUse && (
            <Button
              ref={deleteRef}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirming(true)}
              aria-label={`Borrar el plan ${plan.name}`}
            >
              Borrar
            </Button>
          )}
        </div>
      )}
      {!moving && moveState.message && (
        <p ref={statusRef} tabIndex={-1} role="status" className="max-w-xs text-right text-xs">
          {moveState.message}
          {moveState.allMoved && plan.active && ' Ahora podés desactivarlo.'}
        </p>
      )}
      {state.error && (
        <p role="alert" className="max-w-xs text-right text-xs text-destructive">
          {state.error}
        </p>
      )}
    </div>
  );
}
