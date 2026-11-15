import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, Network } from 'lucide-react';
import { CHAIN_ROLE_LABEL } from '@/lib/chain-labels';
import { getMyChains } from '@/server/chains';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Tus gimnasios' };

export default async function PanelIndexPage() {
  const [workspace, chains] = await Promise.all([getWorkspaces(), getMyChains()]);
  const gyms = workspace?.staff ?? [];

  // Con un solo gimnasio no tiene sentido elegir: se entra directo (sus cadenas están en "Cadena" del menú).
  if (gyms.length === 0 && chains.length === 0) redirect('/panel/nuevo');
  const only = gyms.length === 1 ? gyms[0] : undefined;
  if (only) redirect(`/panel/${only.slug}`);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Tus gimnasios</h1>
      {gyms.length === 0 && <p className="text-sm text-muted-foreground">No sos del equipo de ningún gimnasio.</p>}
      <ul className="grid gap-2">
        {gyms.map((gym) => (
          <li key={gym.gym_id}>
            <Link className="block rounded-lg border p-4 hover:bg-accent" href={`/panel/${gym.slug}`}>
              {gym.gym_name}
            </Link>
          </li>
        ))}
      </ul>
      {chains.length > 0 && (
        <section aria-labelledby="tus-cadenas" className="grid gap-2">
          <h2 id="tus-cadenas" className="text-lg font-semibold">
            Tus cadenas
          </h2>
          <ul className="grid gap-2">
            {chains.map((chain) => (
              <li key={chain.chain_id}>
                <Link
                  className="flex items-center gap-3 rounded-lg border p-4 hover:bg-accent"
                  href={`/cadena/${chain.chain_id}`}
                >
                  <Network aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  <span className="grid min-w-0 flex-1">
                    <span className="break-words">{chain.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {CHAIN_ROLE_LABEL[chain.role] ?? chain.role} · {chain.gym_count}{' '}
                      {chain.gym_count === 1 ? 'gimnasio' : 'gimnasios'}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Link className="text-sm underline" href="/panel/nuevo">
        Crear otro gimnasio
      </Link>
    </main>
  );
}
