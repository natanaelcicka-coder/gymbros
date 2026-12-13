import type { Metadata } from 'next';
import Link from 'next/link';
import { readStaffText } from '@gymbros/crypto';
import { EmptyState, Notice, PageHeader, Panel } from '@/components/admin-ui';
import { ShieldIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { Countdown } from './countdown';
import { CloseGrant, OpenGrant, RevealPhone } from './emergency-forms';

export const metadata: Metadata = { title: 'Emergencia' };

type Grant = {
  id: string;
  gym_id: string | null;
  gym_name: string | null;
  data_scope: string;
  reason: string;
  expires_at: string;
  staff_name: string | null;
  mine: boolean;
};

export default async function EmergencyPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const grantsResult = await supabase.rpc('admin_list_access_grants');

  // El motivo viaja cifrado (D13): se descifra acá y al navegador llega el texto.
  const grants = ((grantsResult.data as unknown as Grant[] | null) ?? []).map((g) => ({
    ...g,
    reason: readStaffText(g.reason) ?? '',
  }));
  // Solo los propios: admin_reveal_user_phone rechaza los accesos que abrió otra persona.
  const contactGrants = grants.filter((grant) => grant.data_scope === 'contact' && grant.mine);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sistema"
        title="Acceso de emergencia"
        description="Para ver un dato de contacto cuando no queda otra salida."
      />

      {/* Tono serio a propósito: cada acceso deja rastro y le llega al gimnasio. */}
      <section
        aria-label="Antes de abrir un acceso"
        className="flex flex-col gap-4 rounded-3xl border-2 border-destructive/50 bg-card p-5 sm:flex-row sm:items-start"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-destructive text-destructive-foreground">
          <ShieldIcon className="size-6" />
        </span>
        <div className="grid gap-1 text-sm">
          <p className="text-base font-bold">Cada acceso queda registrado.</p>
          <p>
            Abre datos de contacto por tiempo limitado (máximo 60 minutos). Queda auditado y el gimnasio recibe un aviso.
          </p>
          <p className="text-muted-foreground">Abrí solo lo que necesitás y cerralo apenas termines.</p>
        </div>
      </section>

      {platformRole !== 'superadmin' ? (
        <EmptyState icon={<ShieldIcon />} title="Solo un superadmin puede abrir accesos de emergencia.">
          Si necesitás un dato de contacto, pedíselo a un superadmin del equipo.
        </EmptyState>
      ) : (
        <>
          {grantsResult.error && <Notice tone="danger">No pudimos traer los accesos vigentes. Probá de nuevo.</Notice>}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Panel
              title="Abrir un acceso"
              description={
                <>
                  Buscá el gimnasio en{' '}
                  <Link className="font-semibold text-foreground underline underline-offset-4" href="/gimnasios">
                    Gimnasios
                  </Link>{' '}
                  para abrir un acceso a sus datos. Acá abrís uno por persona.
                </>
              }
            >
              <OpenGrant />
            </Panel>

            <Panel
              title="Accesos vigentes"
              // En el celular, si hay accesos abiertos van antes del formulario: lo urgente es cerrarlos.
              className={grants.length > 0 ? 'order-first lg:order-none' : undefined}
              actions={
                grants.length > 0 && (
                  <span className="rounded-full bg-foreground px-2.5 py-0.5 text-xs font-bold text-brand tabular-nums">
                    {grants.length} {grants.length === 1 ? 'abierto' : 'abiertos'}
                  </span>
                )
              }
            >
              {grants.length === 0 ? (
                <EmptyState icon={<ShieldIcon />} title="No hay accesos abiertos." className="border-dashed bg-background/60 py-8">
                  Cuando alguien abra uno, aparece acá con el tiempo que le queda.
                </EmptyState>
              ) : (
                <ul className="grid gap-3">
                  {grants.map((grant) => (
                    <li key={grant.id} className="grid gap-3 rounded-2xl border bg-background/60 p-4 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="font-bold break-words">{grant.gym_name ?? 'Usuario'}</span>
                          <span className="rounded-full border bg-card px-2.5 py-0.5 text-xs font-semibold">
                            {grant.data_scope === 'contact' ? 'Contacto' : 'Ficha'}
                          </span>
                        </div>
                        <Countdown expiresAt={grant.expires_at} />
                      </div>
                      <p className="border-l-2 border-highlight pl-3 break-words">{grant.reason}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-muted-foreground">Abre {grant.staff_name ?? 'equipo'}</span>
                        {grant.mine && platformRole === 'superadmin' && <CloseGrant grantId={grant.id} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {contactGrants.length > 0 && (
            <Panel
              title="Ver un teléfono"
              description="Con un acceso de contacto tuyo vigente. La consulta también queda auditada."
            >
              <RevealPhone grants={contactGrants} />
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
