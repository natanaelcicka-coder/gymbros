import type { Metadata } from 'next';
import Link from 'next/link';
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

  const grants = (grantsResult.data as unknown as Grant[] | null) ?? [];
  // Solo los propios: admin_reveal_user_phone rechaza los accesos que abrió otra persona.
  const contactGrants = grants.filter((grant) => grant.data_scope === 'contact' && grant.mine);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Acceso de emergencia</h1>
        <p className="text-sm text-muted-foreground">
          Abre datos de contacto por tiempo limitado (máximo 60 minutos). Queda auditado y el gimnasio recibe un aviso.
        </p>
      </div>

      {platformRole !== 'superadmin' ? (
        <p className="text-sm text-muted-foreground">Solo un superadmin puede abrir accesos de emergencia.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Buscá el gimnasio en{' '}
            <Link className="underline" href="/gimnasios">
              Gimnasios
            </Link>{' '}
            para abrir un acceso a sus datos. Acá abrís uno por persona.
          </p>
          <OpenGrant />

          <section className="grid gap-2">
            <h2 className="text-lg font-medium">Accesos vigentes</h2>
            {grants.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay accesos abiertos.</p>
            ) : (
              <ul className="grid gap-2">
                {grants.map((grant) => (
                  <li key={grant.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{grant.gym_name ?? 'Usuario'}</span>
                      <span className="text-muted-foreground">
                        {grant.data_scope === 'contact' ? 'contacto' : 'ficha'} · abre {grant.staff_name ?? 'equipo'} ·
                        vence en <Countdown expiresAt={grant.expires_at} />
                      </span>
                    </div>
                    <p className="text-muted-foreground">{grant.reason}</p>
                    {grant.mine && platformRole === 'superadmin' && <CloseGrant grantId={grant.id} />}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {contactGrants.length > 0 && <RevealPhone grants={contactGrants} />}
        </>
      )}
    </div>
  );
}
