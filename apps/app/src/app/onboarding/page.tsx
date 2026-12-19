import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { homeFor, safeNextPath } from '@gymbros/core';
import { PRIVACY_VERSION, TERMS_VERSION, acceptedAtSignup } from '@/lib/legal';
import { getClaims } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { OnboardingForm } from './onboarding-form';

export const metadata: Metadata = { title: 'Tus datos' };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next, '');
  // Con la cuenta completa el formulario ni se muestra: el teléfono se cambia en /perfil, con la contraseña.
  const workspace = await getWorkspaces();
  if (workspace?.has_profile && workspace.has_phone) redirect(next && !next.startsWith('/onboarding') ? next : homeFor(workspace));
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Tus datos</h1>
        <p className="text-sm text-muted-foreground">Los usamos para identificarte ante tu gimnasio.</p>
      </div>
      <OnboardingForm
        next={next}
        termsVersion={TERMS_VERSION}
        privacyVersion={PRIVACY_VERSION}
        termsAccepted={acceptedAtSignup((await getClaims())?.user_metadata)}
      />
    </main>
  );
}
