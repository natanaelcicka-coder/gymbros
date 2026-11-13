import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { CheckinKiosk } from './kiosk';

export const metadata: Metadata = { title: 'Check-in' };

export default async function KioskPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sucursal?: string }>;
}) {
  const { slug } = await params;
  const { sucursal } = await searchParams;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  // El kiosco es de dueño y recepción (la RPC lo exige): al resto, el 404 en español.
  if (!gym || (gym.role !== 'owner' && gym.role !== 'reception')) notFound();

  const supabase = await createClient();
  const { data: branches } = await supabase
    .from('gym_branches')
    .select('id, name')
    .eq('gym_id', gym.gym_id)
    .eq('active', true)
    .order('name');

  const branch = sucursal ?? branches?.[0]?.id;
  if (!branch) {
    return (
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold">Check-in</h1>
        <p className="text-sm text-muted-foreground">El gimnasio no tiene sucursales activas.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      {branches && branches.length > 1 && (
        // En el celular el kiosco tapa la pantalla: las sucursales flotan abajo, encima de él, en blanco sobre negro.
        <nav
          aria-label="Elegir sucursal"
          className="flex flex-wrap gap-2 text-sm max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-[60] max-md:justify-center max-md:p-4 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))] max-md:text-white"
        >
          {branches.map((item) => (
            <Link
              key={item.id}
              href={`/panel/${slug}/checkin?sucursal=${item.id}`}
              aria-current={item.id === branch ? 'page' : undefined}
              className={`rounded-md border px-2.5 py-1 max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:rounded-full max-md:border-white/30 max-md:px-4 ${item.id === branch ? 'bg-accent font-medium max-md:bg-white max-md:text-black' : ''}`}
            >
              {item.name}
            </Link>
          ))}
        </nav>
      )}
      <CheckinKiosk gymId={gym.gym_id} branchId={branch} />
    </div>
  );
}
