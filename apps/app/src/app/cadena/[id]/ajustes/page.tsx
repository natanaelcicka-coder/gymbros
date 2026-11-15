import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getChain } from '@/server/chains';
import { CloseChainForm, RenameChainForm } from '../chain-forms';

export const metadata: Metadata = { title: 'Ajustes de la cadena' };

export default async function ChainSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chain = await getChain(id);
  if (!chain || chain.role !== 'holder') notFound();

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-black tracking-tight md:text-3xl">Ajustes</h1>

      <section aria-labelledby="chain-name" className="grid gap-3 rounded-2xl border bg-card p-5">
        <h2 id="chain-name" className="text-base font-bold">
          Nombre de la cadena
        </h2>
        {chain.writable ? (
          <RenameChainForm chainId={chain.chain_id} name={chain.name} />
        ) : (
          <p className="text-sm text-muted-foreground">En solo lectura no se puede cambiar el nombre.</p>
        )}
      </section>

      {/* Cerrar se puede siempre, también en solo lectura (lo permite close_chain). */}
      <section
        aria-labelledby="chain-close"
        className="grid gap-3 rounded-2xl border border-destructive/40 bg-card p-5"
      >
        <h2 id="chain-close" className="text-base font-bold">
          Cerrar la cadena
        </h2>
        <CloseChainForm chainId={chain.chain_id} name={chain.name} />
      </section>
    </div>
  );
}
