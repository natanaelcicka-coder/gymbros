import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePlatformStaff } from '@/server/guard';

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

  const { data, error } = await supabase.rpc('admin_list_gyms', {
    p_search: q || (null as unknown as string),
    p_limit: PAGE,
    p_offset: page * PAGE,
  });

  const rows = (data as unknown as Row[] | null) ?? [];
  const pageHref = (n: number) => {
    const params = new URLSearchParams({ ...(q ? { q } : {}), ...(n ? { p: String(n) } : {}) });
    return `/gimnasios${params.size ? `?${params.toString()}` : ''}`;
  };

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">Gimnasios</h1>
      <form className="flex gap-2" action="/gimnasios">
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre o dirección"
          className="h-9 w-full max-w-sm rounded-md border px-3 text-sm"
          type="search"
        />
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          Buscar
        </button>
      </form>

      {error && <p className="text-sm text-destructive">No pudimos traer la lista.</p>}

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay gimnasios{q ? ` con “${q}”` : ''}.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="p-2">Gimnasio</th>
              <th className="p-2">Estado</th>
              <th className="p-2">Plan</th>
              <th className="p-2">Socios activos</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.gym_id} className="border-b">
                <td className="p-2">
                  <Link className="underline" href={`/gimnasios/${row.gym_id}`}>
                    {row.name}
                  </Link>
                  <span className="ml-2 text-xs text-muted-foreground">/{row.slug}</span>
                </td>
                <td className="p-2">{row.status}</td>
                <td className="p-2">
                  {row.plan_code} · {row.saas_status}
                </td>
                <td className="p-2">
                  {row.active_members}
                  {row.max_active_members ? ` de ${row.max_active_members}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(page > 0 || rows.length === PAGE) && (
        <nav aria-label="Páginas" className="flex gap-3 text-sm">
          {page > 0 && (
            <Link className="underline" href={pageHref(page - 1)}>
              Anterior
            </Link>
          )}
          {/* atajo: con exactamente 50 en la última página, "Siguiente" lleva a una vacía. */}
          {rows.length === PAGE && (
            <Link className="underline" href={pageHref(page + 1)}>
              Siguiente
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
