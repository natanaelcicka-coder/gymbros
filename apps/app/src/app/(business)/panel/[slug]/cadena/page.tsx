import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Info, Mail, Network } from 'lucide-react';
import { PlanGate } from '@/components/plan-gate';
import { CHAIN_ROLE_LABEL, formatDay, NEVER_SHARED, SHARE_LEVEL_LABEL } from '@/lib/chain-labels';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getMyChains } from '@/server/chains';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { CloseChainForm } from '@/app/cadena/[id]/chain-forms';
import { CreateChainForm, GymInviteForm, LeaveChainForm, ShareLevelForm } from './gym-chain-forms';

export const metadata: Metadata = { title: 'Cadena' };

type GymChain = {
  chain_id: string;
  chain_name: string;
  share_level: string;
  is_home: boolean;
  joined_at: string;
  gym_count: number;
};

type GymInvite = {
  invite_id: string;
  chain_id: string;
  chain_name: string;
  invited_by_name: string | null;
  suggested_share_level: string | null;
  gym_count: number;
  created_at: string;
};

function Card({ className = '', children, ...rest }: React.ComponentProps<'section'>) {
  return (
    <section
      className={`grid min-w-0 gap-4 rounded-2xl border bg-card p-5 text-card-foreground ${className}`}
      {...rest}
    >
      {children}
    </section>
  );
}

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default async function GymChainPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [chainRes, invitesRes, plan, myChains] = await Promise.all([
    supabase.rpc('my_gym_chain', { p_gym_id: gym.gym_id }),
    supabase.rpc('my_chain_gym_invites', { p_gym_id: gym.gym_id }),
    getGymPlan(gym.gym_id),
    getMyChains(),
  ]);
  const chain = (chainRes.data as unknown as GymChain | null) ?? null;
  const invites = (invitesRes.data as unknown as GymInvite[] | null) ?? [];
  const failed = chainRes.error || invitesRes.error;
  const myChain = chain ? myChains.find((c) => c.chain_id === chain.chain_id) : undefined;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">Cadena</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Una cadena junta gimnasios que siguen siendo independientes: cada uno paga su plan y tiene sus socios, su caja
          y su equipo. Los dueños de la cadena ven y comparan los números de todos.
        </p>
      </div>

      {failed && (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer los datos de la cadena. Probá de nuevo.
        </p>
      )}

      {!failed && chain && (
        <>
          <Card aria-labelledby="chain-current">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1">
                <h2 id="chain-current" className="flex items-center gap-2 text-lg font-bold">
                  <Network aria-hidden className="size-5 text-muted-foreground" />
                  {chain.chain_name}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {chain.gym_count} {chain.gym_count === 1 ? 'gimnasio' : 'gimnasios'} · tu gimnasio está desde el{' '}
                  {formatDay(chain.joined_at)}
                  {chain.is_home && ' · es el gimnasio del titular'}
                </p>
              </div>
              <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold">
                Comparte: {SHARE_LEVEL_LABEL[chain.share_level] ?? chain.share_level}
              </span>
            </div>
            {myChain ? (
              <Link
                href={`/cadena/${chain.chain_id}`}
                className={`inline-flex min-h-11 w-fit items-center gap-2 rounded-full bg-brand px-4 text-sm font-bold text-brand-foreground hover:bg-brand/90 ${focusRing}`}
              >
                Abrir el panel de la cadena
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">
                No sos del equipo de la cadena: el panel consolidado lo ven sus dueños y supervisores.
              </p>
            )}
          </Card>

          <Card aria-labelledby="chain-share">
            <h2 id="chain-share" className="text-base font-bold">
              Qué comparte tu gimnasio
            </h2>
            <ShareLevelForm gymId={gym.gym_id} current={chain.share_level} />
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              {NEVER_SHARED}
            </p>
          </Card>

          <Card aria-labelledby="chain-leave">
            <h2 id="chain-leave" className="text-base font-bold">
              {chain.is_home ? 'Cerrar la cadena' : 'Salir de la cadena'}
            </h2>
            {chain.is_home ? (
              // Cualquier dueño del gimnasio del titular la cierra: el gimnasio nunca queda atado a la cadena.
              <>
                <p className="text-sm text-muted-foreground">
                  Tu gimnasio es el del titular: no sale solo, la cadena se cierra entera. Si al titular lo sacaste del
                  equipo de tu gimnasio, la cadena quedó en solo lectura y la podés cerrar acá.
                </p>
                <CloseChainForm chainId={chain.chain_id} name={chain.chain_name} />
              </>
            ) : (
              <LeaveChainForm gymId={gym.gym_id} chainName={chain.chain_name} />
            )}
          </Card>
        </>
      )}

      {!failed && !chain && (
        <>
          {invites.length > 0 && (
            <section aria-labelledby="chain-invites" className="grid gap-3">
              <h2 id="chain-invites" className="flex items-center gap-2 text-lg font-bold">
                <Mail aria-hidden className="size-5 text-muted-foreground" />
                Te invitaron a una cadena
              </h2>
              <ul className="grid gap-3">
                {invites.map((invite) => (
                  <li key={invite.invite_id}>
                    <Card>
                      <div className="grid gap-1">
                        <p className="font-bold">{invite.chain_name}</p>
                        <p className="text-sm text-muted-foreground">
                          {invite.gym_count} {invite.gym_count === 1 ? 'gimnasio' : 'gimnasios'}
                          {invite.invited_by_name && ` · te invitó ${invite.invited_by_name}`} · el{' '}
                          {formatDay(invite.created_at)}
                        </p>
                      </div>
                      <GymInviteForm
                        inviteId={invite.invite_id}
                        chainName={invite.chain_name}
                        suggested={invite.suggested_share_level}
                      />
                      <p className="flex items-start gap-2 text-sm text-muted-foreground">
                        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                        {NEVER_SHARED} Lo podés cambiar o salir cuando quieras.
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Card aria-labelledby="chain-create">
            <h2 id="chain-create" className="text-base font-bold">
              Crear una cadena
            </h2>
            {canUse(plan, 'chain') ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Vas a quedar como titular. Después sumás tus otros gimnasios o invitás a los de otros dueños por su
                  @usuario.
                </p>
                <CreateChainForm gymId={gym.gym_id} />
              </>
            ) : (
              <>
                <PlanGate plan={plan} feature="chain" slug={slug} isOwner />
                <p className="text-sm text-muted-foreground">
                  {plan?.plan_code === 'free'
                    ? 'Para sumarte a la cadena de otro dueño, tu gimnasio tiene que estar en un plan pago.'
                    : 'Para sumarte a la cadena de otro dueño no hace falta Max: cuando te inviten, la invitación aparece acá.'}
                </p>
              </>
            )}
          </Card>
        </>
      )}

      {myChains.length > 0 && (
        <section aria-labelledby="my-chains" className="grid gap-2">
          <h2 id="my-chains" className="text-base font-bold">
            Tus cadenas
          </h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {myChains.map((c) => (
              <li key={c.chain_id}>
                <Link
                  href={`/cadena/${c.chain_id}`}
                  className={`flex min-h-12 items-center gap-3 px-4 py-3 text-sm hover:bg-muted ${focusRing}`}
                >
                  <span className="min-w-0 flex-1 font-semibold">{c.name}</span>
                  <span className="text-muted-foreground">{CHAIN_ROLE_LABEL[c.role] ?? c.role}</span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
