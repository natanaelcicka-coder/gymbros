import type { Metadata } from 'next';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { EmptyState, Notice, PageHeader, Panel, StatTile, StatusPill, TableCard } from '@/components/admin-ui';
import { ShieldIcon, UsersIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { PlatformStaffForm } from './team-form';

export const metadata: Metadata = { title: 'Equipo' };

type Row = { user_id: string; role: string; active: boolean; display_name: string | null; created_at: string };

const ROLE_LABEL: Record<string, string> = {
  superadmin: 'Superadmin',
  finance: 'Finanzas',
  support: 'Soporte',
  content_editor: 'Contenido',
  content_reviewer: 'Revisión',
  readonly: 'Solo lectura',
};

export default async function PlatformTeamPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_list_platform_staff');
  const rows = (data as unknown as Row[] | null) ?? [];
  const active = rows.filter((row) => row.active);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Personas"
        title="Equipo de GymBrOS"
        description="Solo un superadmin puede cambiar accesos. Los usuarios se crean desde Supabase Auth."
      />

      {error && <Notice tone="danger">No pudimos leer el equipo. Probá de nuevo.</Notice>}

      {!error && rows.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatTile tone="hero" label="Con acceso" value={active.length} hint="Personas activas en la Admin." />
          <StatTile
            label="Superadmins"
            value={active.filter((row) => row.role === 'superadmin').length}
            hint="Pueden cambiar accesos."
          />
          <StatTile label="Sin acceso" value={rows.length - active.length} hint="Desactivadas, siguen en la lista." />
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {error ? null : rows.length === 0 ? (
          <EmptyState icon={<UsersIcon />} title="Todavía no hay nadie en el equipo">
            Creá el usuario en Supabase Auth, pedile que active el segundo factor en la app GymBrOS (Seguridad) y recién
            después dale un rol con el formulario.
          </EmptyState>
        ) : (
          <TableCard title="Personas con acceso" description={`${rows.length} en total`}>
            <TableHeader>
              <TableRow>
                <TableHead>Persona</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.user_id}>
                  <TableCell>
                    <span className="grid gap-0.5">
                      <span className="font-semibold">{row.display_name ?? 'Sin nombre'}</span>
                      <span className="font-mono text-xs text-muted-foreground">{row.user_id}</span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        row.role === 'superadmin' ? 'bg-[#0b0b0b] text-brand' : 'border bg-card text-foreground'
                      }`}
                    >
                      {row.role === 'superadmin' && <ShieldIcon className="size-3.5" />}
                      {ROLE_LABEL[row.role] ?? row.role}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusPill tone={row.active ? 'success' : 'neutral'}>
                      {row.active ? 'Activo' : 'Inactivo'}
                    </StatusPill>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableCard>
        )}

        {platformRole === 'superadmin' ? (
          <Panel
            title="Dar o cambiar acceso"
            description="Pegá el UUID que figura en Supabase Auth. La persona ya tiene que tener el segundo factor activo. Si ya está en el equipo, se actualiza su rol."
          >
            <PlatformStaffForm />
          </Panel>
        ) : (
          <Notice tone="info">Tu rol no permite cambiar accesos.</Notice>
        )}
      </div>
    </div>
  );
}
