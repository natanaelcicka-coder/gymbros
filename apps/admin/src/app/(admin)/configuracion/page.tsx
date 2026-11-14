import type { Metadata } from 'next';
import { formatDate, gymToday } from '@gymbros/core';
import { ROLE_LABEL } from '@/components/admin-nav-items';
import { Notice, PageHeader, Panel, StatusPill } from '@/components/admin-ui';
import { ThemeSelect } from '@/components/theme-select';
import { toAuthError } from '@/lib/errors';
import { requirePlatformStaff } from '@/server/guard';
import { getTheme } from '@/server/theme';
import { PasswordForm, SignOutEverywhere } from './account-forms';
import { Passkeys } from './passkeys';

export const metadata: Metadata = { title: 'Configuración' };

/** Todo lo de la propia cuenta, para todos los roles del equipo: quien entra solo por la Admin no tiene perfil en la App. */
export default async function SettingsPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const [{ data: claims }, theme, factors, passkeys] = await Promise.all([
    supabase.auth.getClaims(),
    getTheme(),
    supabase.auth.mfa.listFactors(),
    supabase.auth.passkey.list(),
  ]);
  const email = claims?.claims.email;
  const factor = factors.data?.totp?.find((item) => item.status === 'verified');
  const account = [
    ['Email', email ?? 'No pudimos leer tu email.'],
    ['Rol', ROLE_LABEL[platformRole] ?? platformRole],
  ];

  return (
    <div className="grid gap-6">
      <PageHeader eyebrow="Sistema" title="Configuración" description="Tu cuenta en la Admin." />

      <div className="grid max-w-2xl gap-6">
        <Panel title="Cuenta">
          <dl className="grid text-sm">
            {account.map(([name, value]) => (
              <div
                key={name}
                className="flex items-baseline justify-between gap-4 border-b py-2.5 first:pt-0 last:border-0 last:pb-0"
              >
                <dt className="text-muted-foreground">{name}</dt>
                {/* anywhere: un email no tiene espacios y si no rompe la tarjeta en el celular. */}
                <dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel title="Apariencia">
          <ThemeSelect current={theme} />
        </Panel>

        {/* Sin botones a propósito: quitar o cambiar el factor desde acá deja a la persona afuera de la Admin. */}
        <Panel title="Segundo factor" description="El código de 6 números de tu app de autenticación.">
          <StatusPill tone="success">Activo</StatusPill>
          <p className="text-sm">
            {/* created_at es timestamptz: el día se lee en la zona horaria de Argentina. */}
            {factor && `Lo activaste el ${formatDate(gymToday(new Date(factor.created_at)))}. `}
            Te pedimos el código cada vez que entrás y en las acciones delicadas.
          </p>
          <p className="text-sm text-muted-foreground">
            Desde acá no se quita ni se cambia: sin el segundo factor no se entra a la Admin.
          </p>
        </Panel>

        <Panel
          title="Llaves de acceso"
          description="Con una llave entrás con la huella, la cara o el PIN de tu dispositivo, sin escribir la contraseña. Reemplaza a la contraseña, no al segundo factor: después igual te pedimos el código."
        >
          {passkeys.error || !passkeys.data ? (
            <Notice tone="danger">
              {toAuthError(passkeys.error, 'No pudimos leer tus llaves de acceso. Probá de nuevo.')}
            </Notice>
          ) : (
            <Passkeys passkeys={passkeys.data} />
          )}
        </Panel>

        <Panel
          title="Contraseña"
          description="La que escribís para entrar con tu email. Para cambiarla te pedimos un código nuevo. Tus llaves de acceso siguen funcionando."
        >
          <PasswordForm email={email} />
        </Panel>

        <Panel
          title="Sesiones"
          description="Si dejaste la cuenta abierta en otro dispositivo o lo perdiste, cerrá todas las sesiones. En los otros dispositivos puede tardar hasta una hora en cortarse. Después vas a tener que volver a entrar."
        >
          {/* Sin un "Salir" aparte: el del menú ya cierra la sesión en todos los dispositivos (signOut es global por defecto). */}
          <SignOutEverywhere />
        </Panel>
      </div>
    </div>
  );
}
