import type { Metadata } from 'next';
import Link from 'next/link';
import { cn, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { ActionLink, EmptyState, Notice, PageHeader, SearchBar, TableCard } from '@/components/admin-ui';
import { BuildingIcon, SearchIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { GymBoard, GymRows, Members, Owner, type Row } from './gym-board';
import { ChainLink, GymCell, GymStatusPill, PlanChip, SubscriptionPill } from './gym-pills';

export const metadata: Metadata = { title: 'Gimnasios' };

const PAGE = 50;

export default async function GymsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; p?: string; vista?: string; alerta?: string }>;
}) {
  const { q = '', p = '', vista, alerta } = await searchParams;
  const alerts = [
    { value: 'at_limit', label: 'Al 90% del límite de socios' },
    { value: 'read_only', label: 'Solo lectura por límite' },
    { value: 'inactive', label: 'Sin check-ins en 7 días' },
  ];
  const alert = alerts.find((item) => item.value === alerta);
  const page = Math.max(0, Number.parseInt(p, 10) || 0);
  // La tabla es la vista por defecto; cualquier otro valor de ?vista= también cae en la tabla.
  const board = vista === 'tablero';
  const { supabase } = await requirePlatformStaff();

  const [{ data, error }, planRows] = await Promise.all([
    supabase.rpc('admin_list_gyms', {
      p_search: q || (null as unknown as string),
      p_limit: PAGE,
      p_offset: page * PAGE,
      p_alert: alert?.value,
    }),
    // La lista trae solo el código ("estandar"); el nombre con tilde sale del catálogo.
    supabase.from('saas_plans').select('code, name'),
  ]);
  const planName = new Map((planRows.data ?? []).map((plan) => [plan.code, plan.name]));

  const rows = (data as unknown as Row[] | null) ?? [];
  const href = (n: number, tablero = board, filtered = true) => {
    const params = new URLSearchParams({
      ...(q ? { q } : {}),
      ...(filtered && alert ? { alerta: alert.value } : {}),
      ...(n ? { p: String(n) } : {}),
      ...(tablero ? { vista: 'tablero' } : {}),
    });
    return `/gimnasios${params.size ? `?${params.toString()}` : ''}`;
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Gimnasios"
        description="Todos los gimnasios que usan GymBrOS, con su plan y cuántos socios activos tienen."
      />

      {alert && (
        <div className="flex flex-wrap items-center gap-x-4 rounded-xl bg-muted px-4 text-sm">
          <strong>{alert.label}</strong>
          <Link href={href(0, board, false)} className="inline-flex min-h-11 items-center underline">
            Limpiar filtro
          </Link>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <SearchBar
          action="/gimnasios"
          name="q"
          defaultValue={q}
          label="Buscar por nombre o @usuario del gimnasio"
          placeholder="Nombre o @usuario"
        >
          {alert && <input type="hidden" name="alerta" value={alert.value} />}
          {board && <input type="hidden" name="vista" value="tablero" />}
        </SearchBar>
        {/* Links, así la vista queda en la URL. */}
        <nav aria-label="Vista" className="flex gap-1 rounded-xl bg-muted p-1">
          {[
            { label: 'Tabla', tablero: false },
            { label: 'Tablero', tablero: true },
          ].map((option) => {
            const active = option.tablero === board;
            return (
              <Link
                key={option.label}
                href={href(page, option.tablero)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  // En el celular, 44 px de alto para el dedo; desde md, el tamaño de siempre.
                  'flex min-h-11 items-center rounded-lg px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-none md:block md:min-h-0 focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-card font-bold text-foreground shadow-sm max-md:bg-primary max-md:text-primary-foreground max-md:shadow-none'
                    : 'font-medium text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label}
              </Link>
            );
          })}
        </nav>
      </div>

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
            Probá con otra parte del nombre o del @usuario.
          </EmptyState>
        ) : page > 0 ? (
          <EmptyState
            title="No hay más gimnasios"
            action={
              <ActionLink href={href(0)} variant="outline">
                Volver a la primera página
              </ActionLink>
            }
          >
            Esta página quedó vacía: ya viste toda la lista.
          </EmptyState>
        ) : alert ? (
          <EmptyState icon={<BuildingIcon />} title="Sin coincidencias">
            No hay gimnasios con esta alerta.
          </EmptyState>
        ) : (
          <EmptyState icon={<BuildingIcon />} title="Todavía no hay gimnasios">
            Cuando un dueño se dé de alta en /empezar, aparece acá.
          </EmptyState>
        ))
      ) : (
        <>
          {!board && (
            <GymRows
              rows={rows}
              planName={planName}
              label={q ? `Resultados para “${q}”` : 'Todos los gimnasios'}
              className="md:hidden"
            />
          )}
          {board && (
            <>
              <p className="text-sm text-muted-foreground">
                {`${rows.length} en esta página${page > 0 ? ` (página ${page + 1})` : ''}. Los números de cada columna cuentan solo esta página.`}
              </p>
              <GymBoard rows={rows} planName={planName} />
            </>
          )}
          <TableCard
            className={board ? 'hidden' : 'hidden md:grid'}
            title={q ? `Resultados para “${q}”` : 'Todos los gimnasios'}
            description={`${rows.length} en esta página${page > 0 ? ` (página ${page + 1})` : ''}.`}
          >
            <TableHeader>
              <TableRow>
                <TableHead>Gimnasio</TableHead>
                <TableHead>Dueño</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead className="text-right">Socios activos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.gym_id}>
                  <TableCell>
                    <div className="grid gap-1.5">
                      <GymCell id={row.gym_id} name={row.name} slug={row.slug} />
                      <ChainLink row={row} />
                    </div>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <Owner row={row} />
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
                    <Members row={row} end className="ml-auto w-32" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableCard>
        </>
      )}

      {(page > 0 || rows.length === PAGE) && (
        <nav aria-label="Páginas" className="flex flex-wrap items-center gap-2">
          {page > 0 && (
            <ActionLink href={href(page - 1)} variant="outline">
              <span aria-hidden>←</span> Anterior
            </ActionLink>
          )}
          <span className="px-2 text-sm text-muted-foreground">Página {page + 1}</span>
          {/* atajo: con exactamente 50 en la última página, "Siguiente" lleva a una vacía. */}
          {rows.length === PAGE && (
            <ActionLink href={href(page + 1)} variant="outline">
              Siguiente <span aria-hidden>→</span>
            </ActionLink>
          )}
        </nav>
      )}
    </div>
  );
}
