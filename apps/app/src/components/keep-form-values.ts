import { startTransition, type FormEvent } from 'react';

/**
 * onSubmit de un <form action> con useActionState. React resetea el formulario cuando la acción termina, también
 * con error: una casilla o un select volvían a su valor inicial y el reintento guardaba lo que la persona no eligió.
 * El `action` se deja puesto para el envío anterior a que cargue el JavaScript.
 */
export const keepFormValues = (action: (formData: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  // Con el submitter viaja también el name/value del botón que se tocó.
  const formData = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
  startTransition(() => action(formData));
};
