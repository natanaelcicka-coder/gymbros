import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { readNewGymPrefill } from '@/lib/gym-handle';
import { getClaims } from '@/lib/supabase/server';
import { StartForm } from './start-form';

export const metadata: Metadata = { title: 'Empezá con tu gimnasio' };

// Primer paso del dueño: el gimnasio antes que la cuenta. No crea nada todavía (crear exige
// sesión, perfil y MFA); el nombre y el @ viajan por la URL hasta /panel/nuevo.
export default async function StartPage({ searchParams }: { searchParams: Promise<{ codigo?: string | string[] }> }) {
  const signedIn = Boolean(await getClaims());
  // Un link de promoción (/empezar?codigo=…) sigue con el código hasta /panel/nuevo.
  const { code } = readNewGymPrefill(await searchParams);
  return (
    <AuthShell
      title="Empecemos por tu gimnasio"
      lead={
        <>
          Elegí el nombre y tu <span className="text-highlight">@usuario</span>. Después creás la cuenta y ya lo podés
          usar.
        </>
      }
    >
      <StartForm signedIn={signedIn} promoCode={code} />
    </AuthShell>
  );
}
