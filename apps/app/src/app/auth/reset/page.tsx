import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = { title: 'Contraseña nueva' };

export default async function ResetPasswordPage() {
  // El link de recuperación deja la sesión en aal1; con MFA activo, Auth pide aal2 para cambiar la contraseña.
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel === 'aal1' && data.nextLevel === 'aal2') redirect('/seguridad/mfa?next=/auth/reset');

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">Elegí una contraseña nueva</h1>
      <ResetPasswordForm />
    </main>
  );
}
