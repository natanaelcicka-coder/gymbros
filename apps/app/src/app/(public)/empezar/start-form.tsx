'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createGymSchema, slugify } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { HandleStatus, useHandleCheck } from '@/components/gym-handle-status';
import { newGymPath } from '@/lib/gym-handle';

const nameSchema = createGymSchema.shape.name;

export function StartForm({ signedIn, promoCode }: { signedIn: boolean; promoCode: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [nameError, setNameError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const { handle, state, check } = useHandleCheck(slug, city);

  const target = newGymPath({ name, slug: handle, code: promoCode });
  const blocked = state === 'empty' || state === 'format' || state === 'taken';

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message ?? 'Poné el nombre del gimnasio.');
      nameRef.current?.focus();
      return;
    }
    // Ocupado o mal escrito: el aviso de abajo ya dice por qué y qué elegir.
    if (blocked) return slugRef.current?.focus();
    // Si ya tiene sesión va directo a crearlo; si no, primero la cuenta (el destino viaja en next).
    router.push(signedIn ? target : `/signup?next=${encodeURIComponent(target)}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="gym-name">Nombre del gimnasio</Label>
        <Input
          ref={nameRef}
          id="gym-name"
          name="name"
          required
          maxLength={120}
          autoComplete="organization"
          value={name}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? 'gym-name-error' : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setNameError('');
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
        {nameError && (
          <p id="gym-name-error" role="alert" className="text-xs text-destructive">
            {nameError}
          </p>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="gym-city">
          Ciudad <span className="font-normal text-muted-foreground">(opcional)</span>
        </Label>
        <Input
          id="gym-city"
          name="city"
          maxLength={60}
          autoComplete="address-level2"
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="gym-slug">Tu @usuario</Label>
        <div className="relative">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-muted-foreground"
          >
            @
          </span>
          <Input
            ref={slugRef}
            id="gym-slug"
            name="slug"
            required
            maxLength={41}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            // AuthShell le pone pl-4 a todos los campos: acá hace falta lugar para la @.
            className="pl-8!"
            value={slug}
            aria-invalid={state === 'format' || state === 'taken' ? true : undefined}
            aria-describedby="gym-slug-hint gym-slug-status"
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
        </div>
        <p id="gym-slug-hint" className="text-xs text-muted-foreground">
          Con esto te encuentran tus socios. Podés cambiarlo después (una vez cada 30 días).
        </p>
        <HandleStatus
          id="gym-slug-status"
          handle={handle}
          state={state}
          check={check}
          onPick={(s) => {
            setSlugTouched(true);
            setSlug(s);
            slugRef.current?.focus();
          }}
        />
      </div>

      <Button type="submit" variant="brand">
        Continuar
      </Button>

      {!signedIn && (
        <p className="text-sm text-muted-foreground">
          ¿Ya tenés cuenta?{' '}
          <Link
            className="font-semibold text-foreground underline underline-offset-4"
            href={`/login?next=${encodeURIComponent(target)}`}
          >
            Entrá
          </Link>
        </p>
      )}
    </form>
  );
}
