import type { Metadata } from 'next';
import { formatDateTime } from '@gymbros/core';
import { requirePlatformStaff } from '@/server/guard';

export const metadata: Metadata = { title: 'Auditoría' };

type Row = {
  id: string;
  action: string;
  gym_id: string | null;
  actor_kind: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const { supabase } = await requirePlatformStaff();

  const { data, error } = await supabase.rpc('admin_audit_search', {
    p_query: q.length >= 2 ? q : (null as unknown as string),
    p_gym_id: null as unknown as string,
    p_limit: 100,
    p_offset: 0,
  });

  const rows = (data as unknown as Row[] | null) ?? [];

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">Auditoría</h1>
      <form className="flex gap-2" action="/auditoria">
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por acción (member.view, staff.role…)"
          className="h-9 w-full max-w-sm rounded-md border px-3 text-sm"
          type="search"
        />
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          Buscar
        </button>
      </form>

      {error && <p className="text-sm text-destructive">No pudimos traer la auditoría.</p>}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="p-2">Cuándo</th>
            <th className="p-2">Acción</th>
            <th className="p-2">Quién</th>
            <th className="p-2">Gimnasio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b">
              <td className="p-2">{formatDateTime(row.created_at)}</td>
              <td className="p-2">{row.action}</td>
              <td className="p-2">{row.actor_kind}</td>
              <td className="p-2">{row.gym_id ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">Sin registros.</p>}
    </div>
  );
}
