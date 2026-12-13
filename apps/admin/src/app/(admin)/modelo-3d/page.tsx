import type { Metadata } from 'next';
import { Notice, PageHeader } from '@/components/admin-ui';
import { requirePlatformStaff } from '@/server/guard';
import { BodyPreview } from './body-preview';

export const metadata: Metadata = { title: 'Modelo 3D' };

/** Vista previa de "Mi progreso": el mismo visor y los mismos cálculos de la app, con datos de ejemplo. No toca la base. */
export default async function BodyModelPage() {
  await requirePlatformStaff();

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sistema"
        title="Modelo 3D"
        description="La figura y los números de Mi progreso, como los ve cada persona en la app."
      />
      <Notice tone="info">
        Vista previa con datos de ejemplo. La Admin no lee las medidas de ningún socio: se guardan cifradas y solo las
        ve cada persona.
      </Notice>
      <BodyPreview />
    </div>
  );
}
