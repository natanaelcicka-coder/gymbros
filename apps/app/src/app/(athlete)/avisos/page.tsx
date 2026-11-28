import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@gymbros/ui';
import { formatDateTime } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { markAllRead } from '@/server/actions/notifications';

export const metadata: Metadata = { title: 'Avisos' };

type Row = {
  id: string;
  template: string;
  payload: { gym_name?: string; slug?: unknown; text?: unknown };
  read_at: string | null;
  created_at: string;
};

const TITLES: Record<string, string> = {
  'invoice_due_soon.v1': 'Tu cuota está por vencer',
  'invoice_overdue.v1': 'Tenés una cuota vencida',
  'price_increase.v1': 'Cambió el precio de tu plan',
  'membership_cancelled.v1': 'Registramos la baja de tu plan',
  'plan_changed.v1': 'Cambió tu plan',
  'gym_join_request.v1': 'Nuevo pedido de ingreso',
  'member_invite.v1': 'Te invitaron a un gimnasio',
  'staff_invite.v1': 'Te invitaron al equipo',
  'support_access.v1': 'Acceso de soporte',
  'owner_weekly_summary.v1': 'Resumen semanal',
  'gym_status_changed.v1': 'Cambió el estado del gimnasio',
  'trial_ending.v1': 'Tu prueba termina pronto',
  'trial_ended.v1': 'Terminó tu prueba',
  'plan_over_limit.v1': 'Te pasaste del límite de socios',
  'cash_alert.v1': 'Hay un patrón para revisar',
  'auto_inactive.v1': 'Te esperamos en el gimnasio',
  'auto_welcome.v1': 'Te damos la bienvenida',
  'passkey_added.v1': 'Se agregó una llave de acceso a tu cuenta',
};

// El mensaje del dueño en los avisos automáticos (React lo escapa).
const WITH_TEXT = new Set(['auto_inactive.v1', 'auto_welcome.v1']);

export default async function NotificationsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notifications')
    .select('id, template, payload, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  const rows = (data ?? []) as Row[];
  const unread = rows.filter((row) => !row.read_at).length;

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
      <div className="grid gap-1">
        <Link className="inline-flex min-h-11 w-fit items-center text-sm underline" href="/inicio">
          ← Inicio
        </Link>
        <h1 className="text-2xl font-semibold">Avisos</h1>
      </div>

      {unread > 0 && (
        <form action={markAllRead}>
          <Button type="submit" variant="outline">
            Marcar todo como leído ({unread})
          </Button>
        </form>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer tus avisos. Probá de nuevo.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tenés avisos.</p>
      ) : (
        <ul className="grid gap-2 text-sm">
          {rows.map((row) => (
            <li key={row.id} className={`grid gap-1 rounded-lg border p-3 ${row.read_at ? '' : 'bg-accent'}`}>
              <span className="font-medium">{TITLES[row.template] ?? 'Aviso'}</span>
              {WITH_TEXT.has(row.template) && typeof row.payload?.text === 'string' && <span>{row.payload.text}</span>}
              {row.payload?.gym_name && <span className="text-muted-foreground">{row.payload.gym_name}</span>}
              {/* La ruta igual exige ser dueño. */}
              {row.template === 'cash_alert.v1' && typeof row.payload?.slug === 'string' && (
                <Link className="w-fit underline underline-offset-4" href={`/panel/${row.payload.slug}/alertas`}>
                  Ver alertas
                </Link>
              )}
              {row.template === 'passkey_added.v1' && (
                <>
                  <span>
                    Si no fuiste vos, quitala desde Perfil &gt; Llaves de acceso en la App o desde Configuración en la
                    Admin, y después cambiá tu contraseña.
                  </span>
                  <Link className="w-fit underline underline-offset-4" href="/perfil">
                    Ver mis llaves de acceso
                  </Link>
                </>
              )}
              <span className="text-xs text-muted-foreground">
                {formatDateTime(row.created_at)}
                {row.read_at ? '' : ' · sin leer'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
