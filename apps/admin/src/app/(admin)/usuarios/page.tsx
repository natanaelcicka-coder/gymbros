import type { Metadata } from 'next';
import { PageHeader } from '@/components/admin-ui';
import { requirePlatformStaff } from '@/server/guard';
import { UserSearch } from './user-search';

export const metadata: Metadata = { title: 'Usuarios' };

export default async function UsersPage() {
  const { platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'support';

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Personas"
        title="Usuarios"
        description="Búsqueda exacta por email o teléfono. Nunca se muestran el email completo ni el teléfono."
      />
      <UserSearch canEdit={canEdit} />
    </div>
  );
}
