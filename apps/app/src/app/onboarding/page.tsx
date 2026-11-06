import type { Metadata } from 'next';
import { OnboardingForm } from './onboarding-form';

export const metadata: Metadata = { title: 'Tus datos' };

export default function OnboardingPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Tus datos</h1>
        <p className="text-sm text-muted-foreground">Los usamos para identificarte ante tu gimnasio.</p>
      </div>
      <OnboardingForm
        termsVersion={process.env.TERMS_VERSION ?? '2026-11-01'}
        privacyVersion={process.env.PRIVACY_VERSION ?? '2026-11-01'}
      />
    </main>
  );
}
