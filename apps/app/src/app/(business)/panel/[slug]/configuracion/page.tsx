import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { BranchForm, CreateBranchForm, GymDataForm, SettingsForm } from './forms';

export const metadata: Metadata = { title: 'Configuración' };

const TABS = [
  { id: 'datos', label: 'Datos' },
  { id: 'pagos', label: 'Cómo pagan tus socios' },
  { id: 'cuotas', label: 'Cuotas y recargos' },
  { id: 'sucursales', label: 'Sucursales' },
] as const;

type Tab = (typeof TABS)[number]['id'];

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { slug } = await params;
  const { tab: rawTab } = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === rawTab) ? (rawTab as Tab) : 'datos';

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  // La recepción y el entrenador no ven esta pantalla (T14).
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [gymRow, settings, branches] = await Promise.all([
    supabase.from('gyms').select('id, name, payment_instructions').eq('id', gym.gym_id).single(),
    supabase.from('gym_settings').select('*').eq('gym_id', gym.gym_id).single(),
    supabase.from('gym_branches').select('id, name, address, active').eq('gym_id', gym.gym_id).order('name'),
  ]);
  if (!gymRow.data || !settings.data) notFound();

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Configuración</h1>

      <nav aria-label="Secciones de configuración" className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <Link
            key={item.id}
            href={`/panel/${slug}/configuracion?tab=${item.id}`}
            className={`rounded-md border px-3 py-1.5 text-sm ${
              item.id === tab ? 'bg-accent font-medium' : 'hover:bg-accent'
            }`}
            aria-current={item.id === tab ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {tab === 'datos' && (
        <section className="grid gap-3">
          <p className="text-sm text-muted-foreground">La dirección en la app no se puede cambiar.</p>
          <GymDataForm
            section="name"
            gymId={gymRow.data.id}
            slug={slug}
            name={gymRow.data.name}
            instructions={gymRow.data.payment_instructions ?? ''}
          />
        </section>
      )}

      {tab === 'pagos' && (
        <section className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            Los socios ven este texto en la app, en “Cómo pagar”. No hay cobros dentro de la app.
          </p>
          <GymDataForm
            section="pagos"
            gymId={gymRow.data.id}
            slug={slug}
            name={gymRow.data.name}
            instructions={gymRow.data.payment_instructions ?? ''}
          />
        </section>
      )}

      {tab === 'cuotas' && (
        <section className="grid gap-3">
          <SettingsForm
            gymId={gymRow.data.id}
            slug={slug}
            settings={{ ...settings.data, late_fee_value: String(settings.data.late_fee_value) }}
          />
        </section>
      )}

      {tab === 'sucursales' && (
        <section className="grid gap-4">
          <div className="grid gap-2">
            {(branches.data ?? []).map((branch) => (
              <BranchForm key={branch.id} branch={branch} slug={slug} />
            ))}
          </div>
          <CreateBranchForm gymId={gymRow.data.id} slug={slug} />
        </section>
      )}
    </div>
  );
}

