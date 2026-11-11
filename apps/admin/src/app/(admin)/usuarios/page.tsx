import type { Metadata } from 'next';
import { requirePlatformStaff } from '@/server/guard';
import { UserSearch } from './user-search';

export const metadata: Metadata = { title: 'Usuarios' };

export default async function UsersPage() {
  const { platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'support';

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Usuarios</h1>
        <p className="text-sm text-muted-foreground">
          Búsqueda exacta por email o teléfono. Nunca se muestran el email completo ni el teléfono.
        </p>
      </div>
      <UserSearch canEdit={canEdit} />
    </div>
  );
}
