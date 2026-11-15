// Cadenas y franquicias: gimnasios agrupados bajo un titular. Solo conteos y planes, nunca plata (§2.7).
import type { Metadata } from 'next';
import Link from 'next/link';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import {
  ActionLink,
  EmptyState,
  Notice,
  PageHeader,
  rowLinkClass,
  SearchBar,
  StatusPill,
  TableCard,
} from '@/components/admin-ui';
import { NetworkIcon, SearchIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';

export const metadata: Metadata = { title: 'Cadenas' };

const PAGE = 50;

type ChainRow = {
  chain_id: string;
  name: string;
  status: 'active' | 'closed';
  home_gym_id: string;
  home_gym_name: string;
  holder_name: string | null;
  holder_email: string | null;
  gym_count: number;
  active_members: number;
  created_at: string;
};

function Holder({ row }: { row: ChainRow }) {
  if (!row.holder_name && !row.holder_email)
    return <span className="text-sm text-muted-foreground">Sin titular activo</span>;
  return (
    <span className="grid min-w-0 text-sm">
      <span className="break-words font-semibold">{row.holder_name?.trim() || 'Sin nombre'}</span>
      {row.holder_email && <span className="text-muted-foreground [overflow-wrap:anywhere]">{row.holder_email}</span>}
    </span>
  );
}

const gyms = (n: number) => `${n} ${n === 1 ? 'gimnasio' : 'gimnasios'}`;

export default async function ChainsPage({ searchParams }: { searchParams: Promise<{ q?: string; p?: string }> }) {
  const { q = '', p = '' } = await searchParams;
  const page = Math.max(0, Number.parseInt(p, 10) || 0);
  const { supabase } = await requirePlatformStaff();

  const { data, error } = await supabase.rpc('admin_list_chains', {
    p_search: q || (null as unknown as string),
    p_limit: PAGE,
    p_offset: page * PAGE,
  });
  const rows = (data as unknown as ChainRow[] | null) ?? [];
  const href = (n: number) => {
    const params = new URLSearchParams({ ...(q ? { q } : {}), ...(n ? { p: String(n) } : {}) });
    return `/cadenas${params.size ? `?${params.toString()}` : ''}`;
  };
  const title = q ? `Resultados para “${q}”` : 'Todas las cadenas';

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Cadenas"
        description="Gimnasios agrupados bajo un mismo titular. Cada gimnasio sigue pagando su propio plan."
      />

      <SearchBar
        action="/cadenas"
        name="q"
        defaultValue={q}
        maxLength={120}
        label="Buscar por nombre de la cadena"
        placeholder="Nombre de la cadena"
      />

      {error && <Notice tone="danger">No pudimos traer la lista. Probá de nuevo en un rato.</Notice>}

      {rows.length === 0 ? (
        !error &&
        (q ? (
          <EmptyState
            icon={<SearchIcon />}
            title={`No hay cadenas con “${q}”`}
            action={
              <ActionLink href="/cadenas" variant="outline">
                Ver todas las cadenas
              </ActionLink>
            }
          >
            Probá con otra parte del nombre.
          </EmptyState>
        ) : page > 0 ? (
          <EmptyState
            title="No hay más cadenas"
            action={
              <ActionLink href="/cadenas" variant="outline">
                Volver a la primera página
              </ActionLink>
            }
          >
            Esta página quedó vacía: ya viste toda la lista.
          </EmptyState>
        ) : (
          <EmptyState icon={<NetworkIcon />} title="Todavía no hay cadenas">
            Cuando el dueño de un gimnasio en plan Max arme su cadena, aparece acá.
          </EmptyState>
        ))
      ) : (
        <>
          {/* Celular: filas divididas en un contenedor; toda la fila lleva a la ficha. */}
          <ul aria-label={title} className="divide-y overflow-hidden rounded-2xl border bg-card md:hidden">
            {rows.map((row) => (
              <li
                key={row.chain_id}
                className="relative flex min-h-16 items-center gap-3 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring hover:bg-muted"
              >
                <span
                  aria-hidden
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground"
                >
                  <NetworkIcon className="size-5" />
                </span>
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div className="grid min-w-0 gap-0.5">
                    <Link
                      href={`/cadenas/${row.chain_id}`}
                      className="break-words font-semibold leading-tight after:absolute after:inset-0 focus-visible:outline-none"
                    >
                      {row.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      {gyms(row.gym_count)} · titular en {row.home_gym_name}
                    </span>
                  </div>
                  <Holder row={row} />
                  {row.status === 'closed' && <StatusPill tone="neutral">Cerrada</StatusPill>}
                </div>
                <div className="grid shrink-0 text-right text-xs tabular-nums">
                  <span className="text-base font-bold">{row.active_members}</span>
                  <span className="text-muted-foreground">socios activos</span>
                </div>
              </li>
            ))}
          </ul>

          <TableCard
            className="hidden md:grid"
            title={title}
            description={`${rows.length} en esta página${page > 0 ? ` (página ${page + 1})` : ''}.`}
          >
            <TableHeader>
              <TableRow>
                <TableHead>Cadena</TableHead>
                <TableHead>Titular</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right">Gimnasios</TableHead>
                <TableHead className="text-right">Socios activos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.chain_id}>
                  <TableCell>
                    <div className="grid min-w-0 gap-0.5">
                      <Link className={rowLinkClass} href={`/cadenas/${row.chain_id}`}>
                        {row.name}
                      </Link>
                      <span className="text-xs text-muted-foreground">Titular en {row.home_gym_name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <Holder row={row} />
                  </TableCell>
                  <TableCell>
                    {row.status === 'active' ? (
                      <StatusPill tone="success">Activa</StatusPill>
                    ) : (
                      <StatusPill tone="neutral">Cerrada</StatusPill>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{row.gym_count}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{row.active_members}</TableCell>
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
