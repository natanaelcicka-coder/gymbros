import type { Metadata } from 'next';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { ActionLink, EmptyState, Notice, PageHeader, SearchBar, TableCard } from '@/components/admin-ui';
import { AlertIcon, BuildingIcon, SearchIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { GymCell, GymStatusPill, MembersMeter, PlanChip, SubscriptionPill } from './gym-pills';

export const metadata: Metadata = { title: 'Gimnasios' };

type Row = {
  gym_id: string;
  name: string;
  slug: string;
  status: string;
  plan_code: string;
  saas_status: string;
  active_members: number;
  max_active_members: number | null;
  created_at: string;
};

const PAGE = 50;

export default async function GymsPage({ searchParams }: { searchParams: Promise<{ q?: string; p?: string }> }) {
  const { q = '', p = '' } = await searchParams;
  const page = Math.max(0, Number.parseInt(p, 10) || 0);
  const { supabase } = await requirePlatformStaff();

  const [{ data, error }, planRows] = await Promise.all([
    supabase.rpc('admin_list_gyms', {
      p_search: q || (null as unknown as string),
      p_limit: PAGE,
      p_offset: page * PAGE,
    }),
    // La lista trae solo el código ("estandar"); el nombre con tilde sale del catálogo.
    supabase.from('saas_plans').select('code, name'),
  ]);
  const planName = new Map((planRows.data ?? []).map((plan) => [plan.code, plan.name]));

  const rows = (data as unknown as Row[] | null) ?? [];
  const pageHref = (n: number) => {
    const params = new URLSearchParams({ ...(q ? { q } : {}), ...(n ? { p: String(n) } : {}) });
    return `/gimnasios${params.size ? `?${params.toString()}` : ''}`;
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Gimnasios"
        description="Todos los gimnasios que usan GymBrOS, con su plan y cuántos socios activos tienen."
      />

      <SearchBar
        action="/gimnasios"
        name="q"
        defaultValue={q}
        label="Buscar por nombre o dirección"
        placeholder="Nombre o dirección"
      />

      {error && <Notice tone="danger">No pudimos traer la lista. Probá de nuevo en un rato.</Notice>}

      {rows.length === 0 ? (
        !error &&
        (q ? (
          <EmptyState
            icon={<SearchIcon />}
            title={`No hay gimnasios con “${q}”`}
            action={
              <ActionLink href="/gimnasios" variant="outline">
                Ver todos los gimnasios
              </ActionLink>
            }
          >
            Probá con otra parte del nombre o de la dirección.
          </EmptyState>
        ) : page > 0 ? (
          <EmptyState
            title="No hay más gimnasios"
            action={
              <ActionLink href="/gimnasios" variant="outline">
                Volver a la primera página
              </ActionLink>
            }
          >
            Esta página quedó vacía: ya viste toda la lista.
          </EmptyState>
        ) : (
          <EmptyState icon={<BuildingIcon />} title="Todavía no hay gimnasios">
            Cuando un dueño se dé de alta en /empezar, aparece acá.
          </EmptyState>
        ))
      ) : (
        <TableCard
          title={q ? `Resultados para “${q}”` : 'Todos los gimnasios'}
          description={`${rows.length} en esta página${page > 0 ? ` (página ${page + 1})` : ''}.`}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Gimnasio</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Socios activos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const limit = row.max_active_members;
              const near = limit ? row.active_members / limit >= 0.9 : false;
              return (
                <TableRow key={row.gym_id}>
                  <TableCell>
                    <GymCell id={row.gym_id} name={row.name} slug={row.slug} />
                  </TableCell>
                  <TableCell>
                    <GymStatusPill status={row.status} />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PlanChip>{planName.get(row.plan_code) ?? row.plan_code}</PlanChip>
                      <SubscriptionPill status={row.saas_status} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <div className="ml-auto grid w-32 gap-1.5">
                      <span className="flex items-center justify-end gap-1">
                        {near && (
                          <>
                            <AlertIcon className="size-3.5 text-warning" />
                            <span className="sr-only">Al 90% del límite o más:</span>
                          </>
                        )}
                        <span className="font-bold">{row.active_members}</span>
                        <span className="text-muted-foreground">{limit ? `de ${limit}` : 'sin límite'}</span>
                      </span>
                      <MembersMeter active={row.active_members} limit={limit} />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </TableCard>
      )}

      {(page > 0 || rows.length === PAGE) && (
        <nav aria-label="Páginas" className="flex flex-wrap items-center gap-2">
          {page > 0 && (
            <ActionLink href={pageHref(page - 1)} variant="outline">
              <span aria-hidden>←</span> Anterior
            </ActionLink>
          )}
          <span className="px-2 text-sm text-muted-foreground">Página {page + 1}</span>
          {/* atajo: con exactamente 50 en la última página, "Siguiente" lleva a una vacía. */}
          {rows.length === PAGE && (
            <ActionLink href={pageHref(page + 1)} variant="outline">
              Siguiente <span aria-hidden>→</span>
            </ActionLink>
          )}
        </nav>
      )}
    </div>
  );
}
