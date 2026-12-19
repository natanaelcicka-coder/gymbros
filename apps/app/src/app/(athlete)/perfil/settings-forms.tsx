'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { PasswordInput } from '@/components/password-input';
import {
  changePhoneAction,
  savePreferencesAction,
  savePushSubscriptionAction,
  updateNameAction,
  type ProfileState,
} from '@/server/actions/profile';

const initial: ProfileState = {};

function Feedback({ state }: { state: ProfileState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="text-sm text-success">
        Guardado.
      </p>
    );
  }
  return null;
}

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(updateNameAction, initial);
  return (
    <form action={action} className="grid max-w-sm gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="profile-name">Tu nombre</Label>
        <Input id="profile-name" name="displayName" defaultValue={name} required maxLength={80} autoComplete="name" />
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar nombre'}
      </Button>
    </form>
  );
}

export function PhoneForm({ phoneHint }: { phoneHint: string | null }) {
  const [state, action, pending] = useActionState(changePhoneAction, initial);
  return (
    <form action={action} className="grid max-w-sm gap-2">
      <p className="text-sm text-muted-foreground">
        {phoneHint ? `Teléfono actual: •••• ${phoneHint}` : 'Todavía no cargaste tu teléfono.'}
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="profile-phone">Teléfono nuevo</Label>
        <Input id="profile-phone" name="phone" type="tel" inputMode="tel" required placeholder="11 5555 5555" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="profile-password">Tu contraseña</Label>
        <PasswordInput id="profile-password" name="password" autoComplete="current-password" required />
        <p className="text-xs text-muted-foreground">
          Te la pedimos para confirmar. Si entraste con Google, creá una contraseña desde “Olvidé mi contraseña”.
        </p>
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Cambiar teléfono'}
      </Button>
    </form>
  );
}

export function PreferencesForm({
  emailEnabled,
  pushEnabled,
  motivationEnabled,
}: {
  emailEnabled: boolean;
  pushEnabled: boolean;
  motivationEnabled: boolean;
}) {
  const [state, action, pending] = useActionState(savePreferencesAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-2">
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" name="emailEnabled" defaultChecked={emailEnabled} className="size-5" />
        Avisos por email
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" name="pushEnabled" defaultChecked={pushEnabled} className="size-5" />
        Avisos en el celular
      </label>
      <div className="grid gap-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="motivationEnabled"
            defaultChecked={motivationEnabled}
            aria-describedby="motivation-help"
            className="size-4 shrink-0"
          />
          Avisos para motivarte a venir (por ejemplo, si hace días que no venís)
        </label>
        <p id="motivation-help" className="pl-6 text-xs text-muted-foreground">
          Los recordatorios de tus cuotas te llegan siempre.
        </p>
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar preferencias'}
      </Button>
    </form>
  );
}

function base64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

export function PushButton() {
  const [state, setState] = useState<ProfileState>({});
  const [busy, setBusy] = useState(false);

  const isIos = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches;

  async function enable() {
    setBusy(true);
    setState({});
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState({ error: 'No nos diste permiso para las notificaciones.' });
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) {
        setState({ error: 'Falta configurar las notificaciones en el servidor.' });
        return;
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64ToUint8Array(key),
      });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
        setState({ error: 'El navegador no devolvió la suscripción.' });
        return;
      }
      setState(
        await savePushSubscriptionAction({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth }),
      );
    } catch {
      setState({ error: 'No pudimos activar los avisos en este dispositivo.' });
    } finally {
      setBusy(false);
    }
  }

  if (isIos && !standalone) {
    return (
      <p className="text-sm text-muted-foreground">
        En iPhone, los avisos funcionan solo si instalás la app: tocá Compartir y después “Agregar a pantalla de
        inicio”.
      </p>
    );
  }

  return (
    <div className="grid gap-2">
      <Button type="button" variant="outline" className="w-fit" onClick={enable} disabled={busy}>
        {busy ? 'Activando…' : 'Activar avisos en este dispositivo'}
      </Button>
      <Feedback state={state} />
    </div>
  );
}
