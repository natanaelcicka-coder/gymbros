import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CHAIN_ROLE_LABEL, formatDay } from '@/lib/chain-labels';
import { getChain } from '@/server/chains';
import { getWorkspaces } from '@/server/workspaces';
import { CancelInviteForm, ChainStaffRow, InviteChainStaffForm } from '../chain-forms';

export const metadata: Metadata = { title: 'Equipo de la cadena' };

const pill = 'rounded-full bg-secondary px-2 py-0.5 text-xs font-bold';

export default async function ChainStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [chain, workspace] = await Promise.all([getChain(id), getWorkspaces()]);
  // Solo el titular administra la gente de la cadena (get_chain no le manda el equipo a nadie más).
  if (!chain || chain.role !== 'holder' || !chain.staff) notFound();

  const gyms = chain.gyms.map((g) => ({ gym_id: g.gym_id, name: g.name }));
  const gymName = new Map(gyms.map((g) => [g.gym_id, g.name]));

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Equipo de la cadena</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Ver la cadena no da permiso para operar un gimnasio: para cobrar o editar socios hay que ser de su equipo.
          Cada persona entra con su cuenta y activa la verificación en dos pasos.
        </p>
      </div>

      <section aria-labelledby="chain-people" className="grid gap-2">
        <h2 id="chain-people" className="text-lg font-bold">
          Con acceso
        </h2>
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {chain.staff.map((person) => (
            <li key={person.user_id} className="grid gap-3 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{person.display_name ?? 'Sin nombre'}</span>
                {person.user_id === workspace?.user_id && <span className="text-xs text-muted-foreground">(vos)</span>}
                <span className={pill}>{CHAIN_ROLE_LABEL[person.role] ?? person.role}</span>
              </div>
              <p className="text-sm text-muted-foreground">
                {person.all_gyms
                  ? 'Ve todos los gimnasios'
                  : `Ve: ${person.gym_ids.map((g) => gymName.get(g) ?? 'un gimnasio').join(', ') || 'ningún gimnasio'}`}{' '}
                · desde el {formatDay(person.created_at)}
              </p>
              {person.role !== 'holder' && (
                <details>
                  <summary className="w-fit cursor-pointer rounded-sm text-sm font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    Cambiar rol o acceso<span className="sr-only"> de {person.display_name ?? 'esta persona'}</span>
                  </summary>
                  <div className="mt-3">
                    <ChainStaffRow
                      chainId={chain.chain_id}
                      userId={person.user_id}
                      gyms={gyms}
                      role={person.role}
                      allGyms={person.all_gyms}
                      gymIds={person.gym_ids}
                    />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>

      {(chain.staff_invites?.length ?? 0) > 0 && (
        <section aria-labelledby="chain-staff-invites" className="grid gap-2">
          <h2 id="chain-staff-invites" className="text-lg font-bold">
            Invitaciones pendientes
          </h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {chain.staff_invites!.map((invite) => (
              <li key={invite.invite_id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <span className="font-semibold">{invite.email_hint}</span>
                <span className={pill}>{CHAIN_ROLE_LABEL[invite.role] ?? invite.role}</span>
                <span className="text-muted-foreground">
                  {invite.all_gyms ? 'todos los gimnasios' : 'algunos gimnasios'} · vence el{' '}
                  {formatDay(invite.expires_at)}
                </span>
                <div className="ml-auto">
                  <CancelInviteForm kind="staff" inviteId={invite.invite_id} label={invite.email_hint} />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Si invitás de nuevo al mismo email, la invitación anterior deja de valer.
          </p>
        </section>
      )}

      {chain.writable && (
        <section aria-labelledby="chain-invite" className="grid gap-3 rounded-2xl border bg-card p-5">
          <h2 id="chain-invite" className="text-base font-bold">
            Invitar a alguien
          </h2>
          <InviteChainStaffForm chainId={chain.chain_id} gyms={gyms} />
        </section>
      )}
    </div>
  );
}
