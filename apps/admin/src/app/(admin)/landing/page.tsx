import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePlatformStaff } from '@/server/guard';
import { readLanding } from '@/server/landing';
import { LandingEditor } from './landing-editor';

export const metadata: Metadata = { title: 'Landing' };

export default async function LandingPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const content = await readLanding(supabase);

  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Landing</h1>
        <p className="text-sm text-muted-foreground">
          Textos y fotos de la página pública. Al publicar, se ve en menos de un minuto. Los precios salen de{' '}
          <Link className="underline" href="/planes">
            Planes
          </Link>
          .
        </p>
      </div>
      {platformRole === 'superadmin' ? (
        <LandingEditor
          initial={content}
          imageBase={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/landing/`}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Solo un superadmin puede editar la landing.</p>
      )}
    </div>
  );
}
