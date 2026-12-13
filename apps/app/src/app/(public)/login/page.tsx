import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { homeFor, safeNextPath } from '@gymbros/core';
import { AuthShell } from '@/components/auth-shell';
import { getClaims } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Entrar' };

type As = 'gimnasio' | 'socio';

// La cuenta es la misma para los dos: elegir solo cambia los textos y a dónde lleva "crear cuenta".
const COPY: Record<As, { title: string; lead: string }> = {
  gimnasio: { title: 'Entrá a tu gimnasio', lead: 'El panel para cargar socios, registrar pagos y ver quién entró.' },
  socio: { title: 'Entrá como socio', lead: 'Tu carnet, cuándo vence tu cuota y los avisos de tu gimnasio.' },
};

const LINK = 'font-semibold text-foreground underline underline-offset-4';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; como?: string }>;
}) {
  const { next, error, como } = await searchParams;
  const safeNext = safeNextPath(next, '');
  // app.gymbros.ar/ cae acá: quien ya entró va directo a su inicio.
  if (await getClaims()) redirect(safeNext || homeFor(await getWorkspaces()));

  // Por defecto, el dueño. Si viene de un link de socio (carnet, buscar, unirse), arranca en "Soy socio".
  const as: As = como === 'socio' || (!como && safeNext && !safeNext.startsWith('/panel')) ? 'socio' : 'gimnasio';
  const tab = (value: As) => {
    const params = new URLSearchParams({ como: value });
    if (safeNext) params.set('next', safeNext);
    if (error) params.set('error', error);
    return `/login?${params}`;
  };
  const signup = safeNext ? `/signup?next=${encodeURIComponent(safeNext)}` : '/signup';

  return (
    <AuthShell title={COPY[as].title} lead={COPY[as].lead}>
      <nav
        aria-label="¿Cómo entrás?"
        className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1 text-sm font-semibold"
      >
        {(['gimnasio', 'socio'] as const).map((value) => (
          <Link
            key={value}
            href={tab(value)}
            replace
            scroll={false}
            aria-current={as === value ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-full px-2 py-2 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
              as === value ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {value === 'gimnasio' ? 'Dueño o equipo' : 'Soy socio'}
          </Link>
        ))}
      </nav>

      {error === 'link' && (
        <p role="alert" className="text-sm text-destructive">
          El link no es válido o ya venció. Probá de nuevo o pedí uno nuevo.
        </p>
      )}

      <LoginForm next={safeNext} />

      <div className="grid gap-2 text-center text-sm text-muted-foreground">
        {as === 'gimnasio' ? (
          <>
            <p>
              ¿Tu gimnasio todavía no está en GymBrOS?{' '}
              <Link className={LINK} href="/empezar">
                Crealo gratis
              </Link>
            </p>
            <p>Si trabajás en un gimnasio, pedile al dueño que te invite desde el panel.</p>
          </>
        ) : (
          <>
            <p>
              ¿No tenés cuenta?{' '}
              <Link className={LINK} href={signup}>
                Creá una
              </Link>
            </p>
            {!safeNext && (
              <p>
                ¿Tu gimnasio no te mandó un link?{' '}
                <Link className={LINK} href="/signup?next=/buscar">
                  Creá tu cuenta y buscalo
                </Link>
              </p>
            )}
          </>
        )}
      </div>
    </AuthShell>
  );
}
