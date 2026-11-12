import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { homeFor, safeNextPath } from '@gymbros/core';
import { AuthShell } from '@/components/auth-shell';
import { getClaims } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  const safeNext = safeNextPath(next, '');
  // app.gymbros.ar/ cae acá: quien ya entró va directo a su inicio.
  if (await getClaims()) redirect(safeNext || homeFor(await getWorkspaces()));

  return (
    <AuthShell title="Entrá a tu cuenta" lead="Con tu email y contraseña, o con Google.">
      {error === 'link' && (
        <p role="alert" className="text-sm text-destructive">
          El link no es válido o ya venció. Probá de nuevo o pedí uno nuevo.
        </p>
      )}

      <LoginForm next={safeNext} />

      <div className="grid gap-2 text-sm">
        <Link className="w-fit font-medium underline underline-offset-4" href="/forgot-password">
          Olvidé mi contraseña
        </Link>
        <p className="text-muted-foreground">
          ¿No tenés cuenta?{' '}
          <Link
            className="font-semibold text-foreground underline underline-offset-4"
            href={safeNext ? `/signup?next=${encodeURIComponent(safeNext)}` : '/signup'}
          >
            Crear una
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
