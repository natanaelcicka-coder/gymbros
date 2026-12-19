import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronDown, Plus, Upload } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { MEMBER_FILTERS, PAGE_SIZE, searchMembers, type MemberFilter } from '@/server/member-search';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { writeBlockLabel } from '@/lib/saas-plan';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { MemberSearch } from './member-search';
import { MemberTable } from './member-table';

export const metadata: Metadata = { title: 'Socios' };

// En la activa el semáforo toma el color del texto: verde o ámbar sobre negro/lima no pasa el contraste AA.
const pill = (active: boolean) =>
  `inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-3 min-h-11 max-md:outline-none max-md:focus-visible:ring-2 max-md:focus-visible:ring-ring max-md:focus-visible:ring-offset-2 max-md:focus-visible:ring-offset-background md:px-3.5 ${
    active
      ? 'border-primary bg-primary font-bold text-primary-foreground [&>span]:text-current'
      : 'hover:bg-accent max-md:bg-card md:bg-card md:font-medium'
  }`;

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
  const filter =
    (MEMBER_FILTERS as readonly string[]).includes(filtro) && !(filtro === 'deuda' && isTrainer)
      ? (filtro as MemberFilter)
      : null;

  const [access, plan] = await Promise.all([getGymAccess(gym.gym_id), getGymPlan(gym.gym_id)]);
  const canImport = canUse(plan, 'member_import');
  const writable = access?.writable !== false;
  const blocked = writeBlockLabel(access?.write_block ?? null);
  const offset = (Math.max(1, Number(page) || 1) - 1) * PAGE_SIZE;
  // Sin texto: la búsqueda con texto va por POST desde <MemberSearch> y nunca por la URL.
  // El semáforo se filtra en la base: la lista se pagina ahí y filtrar una página en JS perdería socios.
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
  const current = filter ?? '';
  const extra = [
    { id: 'green', label: <AccessBadge status="green" /> },
    { id: 'yellow', label: <AccessBadge status="yellow" /> },
    { id: 'red', label: <AccessBadge status="red" /> },
    { id: 'apto', label: isOwner ? 'Apto vencido o por vencer' : 'Apto vencido' },
  ];
  const activeExtra = extra.find((item) => item.id === current);
  const moreFilters = (
    <>
      {extra.map(({ id, label }) => (
        <Link
          key={id}
          href={withParams({ filtro: id, page: '1' })}
          aria-current={current === id || undefined}
          className={pill(current === id)}
        >
          {label}
        </Link>
      ))}
      {['active', 'archived'].map((id) => (
        <Link
          key={id}
          href={withParams({ estado: id, page: '1' })}
          aria-current={estado === id || undefined}
          className={pill(estado === id)}
        >
          {id === 'active' ? 'Activos' : 'Archivados'}
        </Link>
      ))}
    </>
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Socios</h1>
        {/* El entrenador no carga socios: las pantallas de alta le dan 404. */}
        {isTrainer ? null : writable ? (
          <div className="flex flex-wrap gap-2">
            {/* Importar una planilla es tarea de PC: en el celular no se ofrece. Va antes para que el principal quede a la derecha. */}
            {canImport && (
              <Button
                asChild
                variant="outline"
                className="hidden md:inline-flex md:h-10 md:rounded-full md:px-5 md:font-bold"
              >
                <Link href={`${base}/importar`}>
                  {/* Envuelto como en Cargar socio: un svg hijo directo activa has-[>svg]:px-3 y le gana a md:px-5. */}
                  <span aria-hidden className="inline-flex">
                    <Upload />
                  </span>
                  Importar planilla
                </Link>
              </Button>
            )}
            <Button asChild className="rounded-full px-5 font-bold md:h-10">
              <Link href={`${base}/nuevo`}>
                {/* El ícono va envuelto: un svg hijo directo activa has-[>svg]:px-3 y le gana a px-5. */}
                <span aria-hidden className="inline-flex">
                  <Plus />
                </span>
                Cargar socio
              </Link>
            </Button>
          </div>
        ) : (
          <span
            aria-disabled
            title={`El panel está ${blocked}: no se pueden cargar socios.`}
            className="rounded-md border px-3 py-2 text-sm text-muted-foreground max-md:rounded-full max-md:px-4"
          >
            Cargar socio ({blocked})
          </span>
        )}
      </div>

      {!isTrainer && writable && !canImport && (
        <div className="hidden md:block">
          <PlanGate plan={plan} feature="member_import" slug={slug} isOwner={isOwner} />
        </div>
      )}

      <MemberSearch
        slug={slug}
        archived={estado === 'archived'}
        filter={filter}
        autoFocus
        filters={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link
              className={pill(!current)}
              aria-current={!current || undefined}
              href={withParams({ filtro: '', page: '1' })}
            >
              Todos
            </Link>
            {!isTrainer && (
              <Link
                className={pill(current === 'deuda')}
                aria-current={current === 'deuda' || undefined}
                href={withParams({ filtro: 'deuda', page: '1' })}
              >
                Con deuda
              </Link>
            )}
            <div className="hidden md:contents">{moreFilters}</div>
            <details className="group contents md:hidden" key={current + estado}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-full border bg-card px-3 font-medium">
                Filtros <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
              </summary>
              <div className="flex w-full flex-wrap gap-2">{moreFilters}</div>
            </details>
            {(current || estado === 'archived') && (
              <div className="flex w-full flex-wrap items-center gap-x-3 md:w-auto">
                <span className="flex flex-wrap gap-2 md:hidden">
                  {activeExtra?.label}
                  {estado === 'archived' && 'Archivados'}
                </span>
                <Link className="inline-flex min-h-11 items-center underline" href={base}>
                  Limpiar filtros
                </Link>
              </div>
            )}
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
          <MemberTable rows={rows} avatars={avatars} href={(id) => `${base}/${id}`} />
        )}
        <div className="flex items-center gap-3 text-sm">
          {offset > 0 && (
            <Button asChild variant="outline" className="max-md:rounded-full max-md:px-5">
              <Link href={withParams({ page: String(Number(page) - 1) })}>Anterior</Link>
            </Button>
          )}
          {rows.length === PAGE_SIZE && (
            <Button asChild variant="outline" className="max-md:rounded-full max-md:px-5">
              <Link href={withParams({ page: String(Number(page) + 1) })}>Siguiente</Link>
            </Button>
          )}
        </div>
      </MemberSearch>
    </div>
  );
}
