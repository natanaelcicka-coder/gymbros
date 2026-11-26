'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { toSquareJpeg } from '@/lib/square-jpeg';
import {
  removeLogoAction,
  setHandleAction,
  updatePublicProfileAction,
  uploadLogoAction,
  type PublicState,
} from '@/server/actions/gym-public';

const initial: PublicState = {};

function Feedback({ state }: { state: PublicState }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  if (state.ok) return <p className="text-sm text-success">{state.ok}</p>;
  return null;
}

/** T62: @usuario del gimnasio. Se puede cambiar una vez cada 30 días; el viejo redirige 90 días. */
export function HandleForm({ gymId, slug, nextChangeOn }: { gymId: string; slug: string; nextChangeOn: string | null }) {
  const [state, action, pending] = useActionState(setHandleAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <Label htmlFor="handle">@usuario</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="handle" name="handle" defaultValue={slug} className="max-w-xs" autoComplete="off" required />
        <Button type="submit" disabled={pending || Boolean(nextChangeOn)}>
          {pending ? 'Guardando…' : 'Cambiar'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {nextChangeOn
          ? `Lo podés volver a cambiar desde el ${nextChangeOn}.`
          : 'Lo podés cambiar una vez cada 30 días. El @ anterior lleva a este durante 90 días y nadie más lo puede usar.'}
      </p>
      <Feedback state={state} />
    </form>
  );
}

export function PublicProfileForm({
  gymId,
  slug,
  city,
  listed,
  joinFromSearch,
}: {
  gymId: string;
  slug: string;
  city: string;
  listed: boolean;
  joinFromSearch: boolean;
}) {
  const [state, action, pending] = useActionState(updatePublicProfileAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1.5">
        <Label htmlFor="city">Ciudad o barrio</Label>
        <Input id="city" name="city" defaultValue={city} maxLength={60} placeholder="Ej.: Palermo, CABA" className="max-w-xs" />
      </div>
      <Label className="items-start">
        <input name="listed" type="checkbox" defaultChecked={listed} className="mt-1 size-4" />
        <span>Aparecer en el buscador de GymBrOS</span>
      </Label>
      <Label className="items-start">
        <input name="joinFromSearch" type="checkbox" defaultChecked={joinFromSearch} className="mt-1 size-4" />
        <span>Recibir pedidos de ingreso desde el buscador (los aprobás vos en Solicitudes)</span>
      </Label>
      <p className="text-xs text-muted-foreground">
        El buscador muestra solo el nombre, el @usuario, la ciudad y el logo. Nunca tus socios ni cuántos son.
      </p>
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export function LogoForm({ gymId, slug, logoUrl }: { gymId: string; slug: string; logoUrl: string | null }) {
  const [uploadState, upload, uploading] = useActionState(uploadLogoAction, initial);
  const [removeState, remove, removing] = useActionState(removeLogoAction, initial);
  const [preview, setPreview] = useState<{ blob: Blob; url: string; sent: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  const pending = preview && !(preview.sent && uploadState.ok && !uploading) ? preview : null;
  const shown = pending?.url ?? logoUrl;

  async function choose(file: File | undefined) {
    setProblem(null);
    if (!file) return;
    try {
      const blob = await toSquareJpeg(file);
      setPreview({ blob, url: URL.createObjectURL(blob), sent: false });
    } catch {
      setProblem('No pudimos abrir esa imagen. Probá con otra.');
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-4">
        <span className="grid size-20 place-items-center overflow-hidden rounded-2xl border bg-muted text-xs text-muted-foreground">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- archivo público de Storage, ya chico
            <img src={shown} alt="Logo del gimnasio" className="size-full object-cover" />
          ) : (
            'Sin logo'
          )}
        </span>
        <div className="grid gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Elegir logo"
            onChange={(event) => void choose(event.target.files?.[0])}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            {logoUrl ? 'Cambiar logo' : 'Subir logo'}
          </Button>
          {logoUrl && !pending && (
            <form action={remove}>
              <input type="hidden" name="gymId" value={gymId} />
              <input type="hidden" name="slug" value={slug} />
              <Button type="submit" variant="ghost" size="sm" disabled={removing}>
                {removing ? 'Quitando…' : 'Quitar logo'}
              </Button>
            </form>
          )}
        </div>
      </div>
      {pending && (
        <form
          action={(formData) => {
            formData.set('gymId', gymId);
            formData.set('slug', slug);
            formData.set('logo', new File([pending.blob], 'logo.jpg', { type: 'image/jpeg' }));
            setPreview({ ...pending, sent: true });
            upload(formData);
          }}
          className="flex flex-wrap gap-2"
        >
          <Button type="submit" size="sm" disabled={uploading}>
            {uploading ? 'Guardando…' : 'Guardar este logo'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPreview(null)}>
            Cancelar
          </Button>
        </form>
      )}
      <p className="text-xs text-muted-foreground">Se recorta cuadrado. Aparece en el buscador y en el carnet de tus socios.</p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <Feedback state={uploadState.error || uploadState.ok ? uploadState : removeState} />
    </div>
  );
}
