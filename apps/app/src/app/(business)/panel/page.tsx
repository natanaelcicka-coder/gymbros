import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Tus gimnasios' };

export default async function PanelIndexPage() {
  const workspace = await getWorkspaces();
  const gyms = workspace?.staff ?? [];

  // Con un solo gimnasio no tiene sentido elegir: se entra directo.
  if (gyms.length === 0) redirect('/panel/nuevo');
  const only = gyms.length === 1 ? gyms[0] : undefined;
  if (only) redirect(`/panel/${only.slug}`);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Tus gimnasios</h1>
      <ul className="grid gap-2">
        {gyms.map((gym) => (
          <li key={gym.gym_id}>
            <Link className="block rounded-lg border p-4 hover:bg-accent" href={`/panel/${gym.slug}`}>
              {gym.gym_name}
            </Link>
          </li>
        ))}
      </ul>
      <Link className="text-sm underline" href="/panel/nuevo">
        Crear otro gimnasio
      </Link>
    </main>
  );
}
