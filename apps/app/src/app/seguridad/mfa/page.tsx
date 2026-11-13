import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNextPath } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { MfaForm } from './mfa-form';

export const metadata: Metadata = { title: 'Verificación en dos pasos' };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const target = safeNextPath(next, '/panel');

  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const current = data?.currentLevel ?? 'aal1';
  const pending = data?.nextLevel ?? 'aal1';

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Verificación en dos pasos</h1>
        {current === 'aal2' ? (
          <p className="text-sm text-muted-foreground">Ya está activa en esta sesión. No hace falta nada más.</p>
        ) : pending === 'aal2' ? (
          <p className="text-sm text-muted-foreground">Escribí el código de tu app para entrar al panel.</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Además de tu contraseña, el panel te pide un código que genera tu celular. Así, aunque alguien llegue a
            saber tu contraseña, no puede ver los datos de tus socios ni tus cobros. Se configura una sola vez y lleva
            un minuto.
          </p>
        )}
      </div>

      {current === 'aal2' ? (
        <Link className="text-sm underline" href={target}>
          Continuar
        </Link>
      ) : (
        // Con un factor verificado alcanza con pedir el código; si no hay, hay que darlo de alta.
        <MfaForm mode={pending === 'aal2' ? 'challenge' : 'enroll'} next={target} />
      )}
    </main>
  );
}
