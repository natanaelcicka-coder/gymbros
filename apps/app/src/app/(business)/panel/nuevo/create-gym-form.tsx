'use client';

import { useActionState, useState } from 'react';
import { slugify } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { createGymAction, type CreateGymState } from '@/server/actions/gyms';

const initial: CreateGymState = {};

export function CreateGymForm() {
  const [state, action, pending] = useActionState(createGymAction, initial);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);

  return (
    <form action={action} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="name">Nombre del gimnasio</Label>
        <Input
          id="name"
          name="name"
          required
          maxLength={120}
          onChange={(e) => {
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="slug">Dirección en la app</Label>
        <Input
          id="slug"
          name="slug"
          required
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value);
          }}
          autoCapitalize="none"
          spellCheck={false}
        />
        <p className="text-xs text-muted-foreground">Queda en la dirección de tu gimnasio. Después no se cambia.</p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="branchName">Primera sucursal</Label>
        <Input id="branchName" name="branchName" required maxLength={80} defaultValue="Central" />
        <p className="text-xs text-muted-foreground">Podés sumar más sucursales después, en Configuración.</p>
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
