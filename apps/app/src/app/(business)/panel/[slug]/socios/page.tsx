import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@gymbros/ui';
import { PAGE_SIZE, searchMembers } from '@/server/member-search';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { writeBlockLabel } from '@/lib/saas-plan';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { MemberSearch } from './member-search';
import { MemberTable } from './member-table';

export const metadata: Metadata = { title: 'Socios' };

export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ estado?: string; filtro?: string; page?: string }>;
}) {
  const { slug } = await params;
  const { estado = 'active', filtro = '', page = '1' } = await searchParams;

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) notFound();
  const isOwner = gym.role === 'owner';
  const isTrainer = gym.role === 'trainer';
  // El entrenador no ve plata: el filtro de deuda no aplica para él (la RPC además lo rechaza).
  const filter = filtro === 'apto' || (filtro === 'deuda' && !isTrainer) ? (filtro as 'apto' | 'deuda') : null;

  const [access, plan] = await Promise.all([getGymAccess(gym.gym_id), getGymPlan(gym.gym_id)]);
  const canImport = canUse(plan, 'member_import');
  const writable = access?.writable !== false;
  const blocked = writeBlockLabel(access?.write_block ?? null);
  const offset = (Math.max(1, Number(page) || 1) - 1) * PAGE_SIZE;
  // Sin texto: la búsqueda con texto va por POST desde <MemberSearch> y nunca por la URL.
  const { rows, avatars, error } = await searchMembers({
    gymId: gym.gym_id,
    query: '',
    archived: estado === 'archived',
    filter,
    offset,
  });

  const base = `/panel/${slug}/socios`;
  const withParams = (next: Record<string, string>) => {
    const merged: Record<string, string> = {
      ...(estado !== 'active' ? { estado } : {}),
      ...(filtro ? { filtro } : {}),
      ...next,
    };
    // Un valor vacío borra el parámetro: así "Todos" saca el filtro en vez de heredarlo.
    const params = new URLSearchParams(Object.entries(merged).filter(([, value]) => value !== ''));
    return `${base}${params.size ? `?${params.toString()}` : ''}`;
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Socios</h1>
        {/* El entrenador no carga socios: las pantallas de alta le dan 404. */}
        {isTrainer ? null : writable ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href={`${base}/nuevo`}>Cargar socio</Link>
            </Button>
            {canImport && (
              <Button asChild>
                <Link href={`${base}/importar`}>Importar planilla</Link>
              </Button>
            )}
          </div>
        ) : (
          <span
            aria-disabled
            title={`El panel está ${blocked}: no se pueden cargar socios.`}
            className="rounded-md border px-3 py-2 text-sm text-muted-foreground"
          >
            Cargar socio ({blocked})
          </span>
        )}
      </div>

      {!isTrainer && writable && !canImport && (
        <PlanGate plan={plan} feature="member_import" slug={slug} isOwner={isOwner} />
      )}

      <MemberSearch
        slug={slug}
        archived={estado === 'archived'}
        filter={filter}
        filters={
          <div className="flex flex-wrap gap-2 text-sm">
            {[
              { id: '', label: 'Todos' },
              ...(isTrainer ? [] : [{ id: 'deuda', label: 'Con deuda' }]),
              { id: 'apto', label: isOwner ? 'Apto vencido o por vencer' : 'Apto vencido' },
            ].map((item) => (
              <Link
                key={item.id || 'todos'}
                href={withParams({ filtro: item.id, page: '1' })}
                aria-current={filtro === item.id ? 'page' : undefined}
                className={`rounded-md border px-2.5 py-1 ${filtro === item.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
              >
                {item.label}
              </Link>
            ))}
            <span className="mx-1 text-muted-foreground">·</span>
            {[
              { id: 'active', label: 'Activos' },
              { id: 'archived', label: 'Archivados' },
            ].map((item) => (
              <Link
                key={item.id}
                href={withParams({ estado: item.id, page: '1' })}
                aria-current={estado === item.id ? 'page' : undefined}
                className={`rounded-md border px-2.5 py-1 ${estado === item.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos cargar la lista. Probá de nuevo.
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {filter || estado === 'archived' ? 'No hay socios con este filtro.' : 'Todavía no cargaste socios.'}
          </p>
        ) : (
          <MemberTable base={base} rows={rows} avatars={avatars} />
        )}
        <div className="flex items-center gap-3 text-sm">
          {offset > 0 && (
            <Link className="underline" href={withParams({ page: String(Number(page) - 1) })}>
              Anterior
            </Link>
          )}
          {rows.length === PAGE_SIZE && (
            <Link className="underline" href={withParams({ page: String(Number(page) + 1) })}>
              Siguiente
            </Link>
          )}
        </div>
      </MemberSearch>
    </div>
  );
}
