'use client';

import { startTransition, useActionState, useEffect, useRef, type FormEvent } from 'react';

/**
 * useActionState para un formulario que no se tiene que vaciar si la acción devuelve un error.
 * Con `<form action={...}>` React resetea el formulario al terminar, también con error: un código TOTP mal
 * tipeado borraba el motivo escrito y devolvía casillas y selects a su valor inicial. Acá se resetea solo si salió bien.
 * Uso: `const [state, form, pending] = useFormAction(accion, inicial)` y `<form {...form}>`.
 */
export function useFormAction<State extends { ok?: unknown }>(
  serverAction: (prev: State, data: FormData) => Promise<State>,
  initial: State,
) {
  const [state, action, pending] = useActionState<State, FormData>(
    serverAction as (prev: Awaited<State>, data: FormData) => Promise<State>,
    initial as Awaited<State>,
  );
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
  return [state, { ref, onSubmit }, pending] as const;
}
