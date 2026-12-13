import type { Metadata } from 'next';
import Link from 'next/link';
import { LANDING_DEFAULT } from '@gymbros/core';
import { EmptyState, Notice, PageHeader } from '@/components/admin-ui';
import { ShieldIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { readLanding } from '@/server/landing';
import { LandingEditor } from './landing-editor';

export const metadata: Metadata = { title: 'Landing' };

export default async function LandingPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  // Si no se puede leer lo publicado, el editor arranca con el de fábrica y avisa: publicar es decisión de quien edita.
  const content = await readLanding(supabase).catch(() => null);
  // La landing pública vive en la raíz de la app; sin la variable no hay a dónde mandar el link.
  const publicUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');

  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Landing"
        description={
          <>
            Textos y fotos de la página pública. Al publicar, se ve en hasta un minuto. Los precios salen de{' '}
            <Link
              className="font-semibold text-foreground underline underline-offset-2 hover:text-highlight"
              href="/planes"
            >
              Planes
            </Link>
            .
          </>
        }
        actions={
          publicUrl &&
          platformRole !== 'superadmin' && (
            <a
              href={`${publicUrl}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Ver la página publicada
              <span className="sr-only"> (se abre en otra pestaña)</span>
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4 shrink-0"
              >
                <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            </a>
          )
        }
      />
      {!content && (
        <Notice tone="danger">
          No pudimos leer la landing publicada: abajo está la de fábrica. Recargá la página antes de publicar, o vas a
          reemplazar lo que hay.
        </Notice>
      )}
      {platformRole === 'superadmin' ? (
        <LandingEditor
          initial={content ?? LANDING_DEFAULT}
          imageBase={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/landing/`}
          publicUrl={publicUrl}
        />
      ) : (
        <EmptyState icon={<ShieldIcon />} title="Solo un superadmin puede editar la landing.">
          Tu rol puede ver esta sección, pero no publicar. Si hay que cambiar un texto o una foto, pedíselo a un
          superadmin.
        </EmptyState>
      )}
    </div>
  );
}
