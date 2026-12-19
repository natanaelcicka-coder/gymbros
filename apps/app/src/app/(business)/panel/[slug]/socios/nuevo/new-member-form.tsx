'use client';

import Link from 'next/link';
import { startTransition, useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { createMemberAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

export function NewMemberForm({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, action, pending] = useActionState(createMemberAction, initial);

  return (
    <form
      action={action}
      // React resetea un <form action> al terminar: con el aviso de duplicado se borraba todo y «Crear igual» no andaba.
      onSubmit={(event) => {
        event.preventDefault();
        // «Crear igual» manda allowDuplicate=on. Se suma a mano: Safari anterior a 16.4 ignora el botón pasado a FormData.
        const formData = new FormData(event.currentTarget);
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (submitter?.name) formData.set(submitter.name, submitter.value);
        startTransition(() => action(formData));
      }}
      className="grid max-w-md gap-3"
    >
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />

      <div className="grid gap-1.5">
        <Label htmlFor="displayName">Nombre y apellido</Label>
        <Input id="displayName" name="displayName" required maxLength={120} autoComplete="off" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="phone">Teléfono</Label>
        <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="11 5555 5555" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" inputMode="email" autoComplete="off" />
        <p className="text-xs text-muted-foreground">Con teléfono o email alcanza; sirve para detectar duplicados.</p>
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      {/* Va antes que «Crear igual»: Enter usa el primer botón del formulario y no tiene que saltear el aviso. */}
      <Button type="submit" disabled={pending}>
        {pending ? 'Guardando…' : 'Cargar socio'}
      </Button>

      {state.duplicate && state.duplicate.length > 0 && (
        <div className="grid gap-2 rounded-lg border p-3">
          <p className="text-sm font-medium">Ya hay una ficha con ese contacto:</p>
          <ul className="grid gap-1 text-sm">
            {state.duplicate.map((candidate) => (
              <li key={candidate.gym_member_id}>
                <Link className="underline" href={`/panel/${slug}/socios/${candidate.gym_member_id}`}>
                  {candidate.display_name}
                </Link>
                {candidate.phone_hint && (
                  <span className="ml-2 text-muted-foreground">•••• {candidate.phone_hint}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            ¿Es la misma persona? Abrí su ficha. Si es otra persona, creá la ficha igual.
          </p>
          <Button type="submit" name="allowDuplicate" value="on" variant="outline" disabled={pending}>
            Crear igual
          </Button>
        </div>
      )}
    </form>
  );
}
