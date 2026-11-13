'use client';

import { useActionState, useRef, useState } from 'react';
import { slugify } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { HandleStatus, useHandleCheck } from '@/components/gym-handle-status';
import { createGymAction, type GymFormState } from '@/server/actions/gyms';

const initial: GymFormState = {};

export function CreateGymForm({
  defaults,
}: {
  defaults: { name: string; slug: string; branch: string; code: string };
}) {
  const [state, action, pending] = useActionState(createGymAction, initial);
  const [slug, setSlug] = useState(defaults.slug || slugify(defaults.name));
  // Si el @ ya vino elegido de /empezar, escribir el nombre no lo pisa.
  const [slugTouched, setSlugTouched] = useState(Boolean(defaults.slug));
  const slugRef = useRef<HTMLInputElement>(null);
  const check = useHandleCheck(slug);

  return (
    // React vacía los campos al terminar la acción: con error, los defaultValue vuelven a lo que escribió.
    <form action={action} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="name">Nombre del gimnasio</Label>
        <Input
          id="name"
          name="name"
          required
          maxLength={120}
          defaultValue={state.values?.name ?? defaults.name}
          onChange={(e) => {
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="slug">Dirección en la app</Label>
        <Input
          ref={slugRef}
          id="slug"
          name="slug"
          required
          value={slug}
          aria-invalid={check.state === 'format' || check.state === 'taken' ? true : undefined}
          aria-describedby="slug-hint slug-status"
          onChange={(e) => {
            setSlugTouched(true);
            // La @ es parte de cómo se muestra, no del @usuario: si la escriben, no cuenta.
            setSlug(e.target.value.replace(/^\s*@+/, ''));
          }}
          autoCapitalize="none"
          spellCheck={false}
        />
        <p id="slug-hint" className="text-xs text-muted-foreground">
          Es tu @usuario y queda en la dirección de tu gimnasio. Podés cambiarlo después (una vez cada 30 días).
        </p>
        <HandleStatus
          id="slug-status"
          {...check}
          onPick={(s) => {
            setSlugTouched(true);
            setSlug(s);
            slugRef.current?.focus();
          }}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="branchName">Primera sucursal</Label>
        <Input
          id="branchName"
          name="branchName"
          required
          maxLength={80}
          defaultValue={state.values?.branchName ?? defaults.branch}
        />
        <p className="text-xs text-muted-foreground">
          Con el plan Max podés sumar más sedes después, en Configuración.
        </p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="promoCode">
          Código de promoción <span className="font-normal text-muted-foreground">(opcional)</span>
        </Label>
        <Input
          id="promoCode"
          name="promoCode"
          maxLength={32}
          defaultValue={state.values?.promoCode ?? defaults.code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="uppercase"
        />
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending}>
        {pending ? 'Creando…' : 'Crear gimnasio'}
      </Button>
    </form>
  );
}
