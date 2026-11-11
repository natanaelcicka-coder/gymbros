import type { Metadata } from 'next';
import { requirePlatformStaff } from '@/server/guard';
import { PlatformStaffForm } from './team-form';

export const metadata: Metadata = { title: 'Equipo' };

type Row = { user_id: string; role: string; active: boolean; display_name: string | null; created_at: string };

export default async function PlatformTeamPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_list_platform_staff');
  const rows = (data as unknown as Row[] | null) ?? [];

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Equipo de GymBrOS</h1>
      <p className="text-sm text-muted-foreground">
        Solo un superadmin puede cambiar accesos. Los usuarios se crean desde Supabase Auth.
      </p>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          No pudimos leer el equipo. Probá de nuevo.
        </p>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="p-2">Persona</th>
            <th className="p-2">Rol</th>
            <th className="p-2">Estado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.user_id} className="border-b">
              <td className="p-2">
                {row.display_name ?? 'Sin nombre'}
                <span className="ml-2 font-mono text-xs text-muted-foreground">{row.user_id}</span>
              </td>
              <td className="p-2">{row.role}</td>
              <td className="p-2">{row.active ? 'activo' : 'inactivo'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {platformRole === 'superadmin' ? (
        <PlatformStaffForm />
      ) : (
        <p className="text-sm text-muted-foreground">Tu rol no permite cambiar accesos.</p>
      )}
    </div>
  );
}
