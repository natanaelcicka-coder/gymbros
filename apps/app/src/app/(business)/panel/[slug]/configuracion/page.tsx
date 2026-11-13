import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { formatDate } from '@gymbros/core';
import { gymLogoUrl } from '@/lib/gym-logo';
import { BranchForm, CreateBranchForm, GymDataForm, SettingsForm } from './forms';
import { HandleForm, LogoForm, PublicProfileForm } from './public-profile-forms';

export const metadata: Metadata = { title: 'Configuración' };

const TABS = [
  { id: 'datos', label: 'Datos' },
  { id: 'pagos', label: 'Cómo pagan tus socios' },
  { id: 'cuotas', label: 'Cuotas y recargos' },
  { id: 'sucursales', label: 'Sedes' },
  { id: 'publico', label: 'Perfil público' },
] as const;

type Tab = (typeof TABS)[number]['id'];

/** Si cambió el @ hace menos de 30 días, la fecha desde la que puede volver a cambiarlo. */
function nextHandleChange(changedAt: string | null): string | null {
  if (!changedAt) return null;
  const next = new Date(new Date(changedAt).getTime() + 30 * 86_400_000);
  return next > new Date() ? formatDate(next) : null;
}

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
  const [gymRow, settings, branches, subscription] = await Promise.all([
    supabase
      .from('gyms')
      .select('id, name, payment_instructions, city, logo_path, listed, join_from_search, slug_changed_at')
      .eq('id', gym.gym_id)
      .single(),
    supabase.from('gym_settings').select('*').eq('gym_id', gym.gym_id).single(),
    supabase.from('gym_branches').select('id, name, address, active').eq('gym_id', gym.gym_id).order('name'),
    supabase.from('gym_saas_subscriptions').select('plan_code').eq('gym_id', gym.gym_id).maybeSingle(),
  ]);
  if (!gymRow.data || !settings.data) notFound();

  // Las sedes adicionales son del plan Max: sin la función no ofrecemos el alta (la RPC igual la frena).
  const multiBranch =
    tab === 'sucursales' && subscription.data
      ? await supabase
          .from('saas_plan_features')
          .select('enabled')
          .eq('plan_code', subscription.data.plan_code)
          .eq('feature', 'multi_branch')
          .maybeSingle()
      : null;
  const canAddBranch = multiBranch?.data?.enabled === true;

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
          <p className="text-sm text-muted-foreground">La dirección en la app es tu @usuario: se cambia en Perfil público.</p>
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
          {canAddBranch ? (
            <CreateBranchForm gymId={gymRow.data.id} slug={slug} />
          ) : (
            <p className="max-w-md rounded-lg border p-3 text-sm">
              Las sedes adicionales están en el plan Max.{' '}
              <Link className="underline" href={`/panel/${slug}/plan-gymbros`}>
                Mirá Plan GymBrOS
              </Link>
            </p>
          )}
        </section>
      )}

      {tab === 'publico' && (
        <section className="grid gap-6">
          <HandleForm
            gymId={gymRow.data.id}
            slug={slug}
            nextChangeOn={nextHandleChange(gymRow.data.slug_changed_at)}
          />
          <LogoForm gymId={gymRow.data.id} slug={slug} logoUrl={gymLogoUrl(gymRow.data.logo_path)} />
          <PublicProfileForm
            gymId={gymRow.data.id}
            slug={slug}
            city={gymRow.data.city ?? ''}
            listed={gymRow.data.listed}
            joinFromSearch={gymRow.data.join_from_search}
          />
        </section>
      )}
    </div>
  );
}
