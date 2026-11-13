import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getWorkspaces } from '@/server/workspaces';
import { NewMemberForm } from './new-member-form';

export const metadata: Metadata = { title: 'Nuevo socio' };

export default async function NewMemberPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Cargar socio</h1>
        <p className="text-sm text-muted-foreground">Después le asignás un plan desde la ficha.</p>
      </div>
      <NewMemberForm gymId={gym.gym_id} slug={slug} />
      <Link className="text-sm underline" href={`/panel/${slug}/socios`}>
        Volver a la lista
      </Link>
    </div>
  );
}
