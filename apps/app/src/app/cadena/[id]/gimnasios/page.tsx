import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Crown, Mail } from 'lucide-react';
import { formatDay, PLAN_LABEL, SHARE_LEVEL_LABEL } from '@/lib/chain-labels';
import { getChain } from '@/server/chains';
import { AddOwnGymForm, CancelInviteForm, InviteGymForm, RemoveGymForm } from '../chain-forms';

export const metadata: Metadata = { title: 'Gimnasios de la cadena' };

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const pill = 'rounded-full bg-secondary px-2 py-0.5 text-xs font-bold';

export default async function ChainGymsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chain = await getChain(id);
  if (!chain) {
    return (
      <p role="alert" className="rounded-2xl border bg-card p-5 text-sm text-destructive">
        No pudimos traer los gimnasios de la cadena. Probá de nuevo.
      </p>
    );
  }

  const manages = chain.role === 'holder' || chain.role === 'owner';
  // Solo los que la RPC aceptaría: es dueño, plan pago y en ninguna cadena.
  const ownGyms = chain.addable_gyms ?? [];

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Gimnasios</h1>
        <p className="text-sm text-muted-foreground">
          {chain.gyms.length} {chain.gyms.length === 1 ? 'gimnasio' : 'gimnasios'}
          {chain.all_gyms ? '' : ' a los que tenés acceso'}. Cada uno paga su plan y decide qué comparte.
        </p>
      </div>

      <ul aria-label="Gimnasios de la cadena" className="divide-y overflow-hidden rounded-2xl border bg-card">
        {chain.gyms.map((gym) => (
          <li key={gym.gym_id} className="grid gap-3 px-4 py-3 md:flex md:items-center md:gap-4">
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="break-words font-bold">{gym.name}</span>
                {gym.is_home && (
                  <span className={`${pill} inline-flex items-center gap-1 bg-brand text-brand-foreground`}>
                    <Crown aria-hidden className="size-3" />
                    Gimnasio del titular
                  </span>
                )}
              </div>
              <span className="text-sm text-muted-foreground">
                @{gym.slug} · {gym.active_members} {gym.active_members === 1 ? 'socio activo' : 'socios activos'} ·
                desde el {formatDay(gym.joined_at)}
              </span>
              <div className="flex flex-wrap gap-2">
                <span className={pill}>Plan {PLAN_LABEL[gym.plan_code ?? ''] ?? gym.plan_code ?? 'sin plan'}</span>
                <span className={pill}>Comparte: {SHARE_LEVEL_LABEL[gym.share_level] ?? gym.share_level}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {gym.is_my_gym && (
                <Link
                  href={`/panel/${gym.slug}`}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-4 text-sm font-medium hover:bg-muted md:min-h-9 ${focusRing}`}
                >
                  Ir a su panel<span className="sr-only">: {gym.name}</span>
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              )}
              {chain.role === 'holder' && !gym.is_home && (
                <RemoveGymForm chainId={chain.chain_id} gymId={gym.gym_id} gymName={gym.name} />
              )}
            </div>
          </li>
        ))}
      </ul>

      {(chain.gym_invites?.length ?? 0) > 0 && (
        <section aria-labelledby="gym-invites" className="grid gap-2">
          <h2 id="gym-invites" className="flex items-center gap-2 text-lg font-bold">
            <Mail aria-hidden className="size-5 text-muted-foreground" />
            Invitaciones pendientes
          </h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {chain.gym_invites!.map((invite) => (
              <li key={invite.invite_id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <span className="font-semibold">{invite.gym_name}</span>
                <span className="text-muted-foreground">
                  @{invite.slug} · invitado el {formatDay(invite.created_at)} · esperando que su dueño acepte
                </span>
                {manages && (
                  <div className="ml-auto">
                    <CancelInviteForm kind="gym" inviteId={invite.invite_id} label={invite.gym_name} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {manages && chain.writable && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-labelledby="add-own" className="grid content-start gap-3 rounded-2xl border bg-card p-5">
            <h2 id="add-own" className="text-base font-bold">
              Sumar uno de tus gimnasios
            </h2>
            {ownGyms.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No tenés otros gimnasios para sumar: tienen que ser tuyos, estar en un plan pago y no estar en otra
                cadena. Podés crear uno desde{' '}
                <Link href="/panel/nuevo" className="font-semibold underline underline-offset-4">
                  Crear otro gimnasio
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Entra directo y comparte socios y cobros. Lo podés bajar después.
                </p>
                <AddOwnGymForm chainId={chain.chain_id} gyms={ownGyms} />
              </>
            )}
          </section>
          <section aria-labelledby="invite-gym" className="grid content-start gap-3 rounded-2xl border bg-card p-5">
            <h2 id="invite-gym" className="text-base font-bold">
              Invitar el gimnasio de otro dueño
            </h2>
            <p className="text-sm text-muted-foreground">
              Su dueño acepta y elige qué comparte. Sin aceptación no ves nada.
            </p>
            <InviteGymForm chainId={chain.chain_id} />
          </section>
        </div>
      )}
    </div>
  );
}
