import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getWorkspaces } from '@/server/workspaces';
import { ImportWizard } from './import-wizard';

export const metadata: Metadata = { title: 'Importar planilla' };

export default async function ImportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <Link className="text-sm underline" href={`/panel/${slug}/socios`}>
          ← Socios
        </Link>
        <h1 className="text-2xl font-semibold">Importar planilla</h1>
        <p className="text-sm text-muted-foreground">
          Cargá muchos socios de una vez. Nada se guarda hasta que confirmes.
        </p>
      </div>
      <ImportWizard gymId={gym.gym_id} slug={slug} />
    </div>
  );
}
