import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { safeNextPath } from '@gymbros/core';
import { AuthShell } from '@/components/auth-shell';
import { createClient } from '@/lib/supabase/server';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = { title: 'Contraseña nueva' };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // El link de recuperación deja la sesión en aal1; con MFA activo, Auth pide aal2 para cambiar la contraseña.
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel === 'aal1' && data.nextLevel === 'aal2') redirect('/seguridad/mfa?next=/auth/reset');

  return (
    <AuthShell title="Elegí una contraseña nueva">
      <ResetPasswordForm next={safeNextPath((await searchParams).next, '')} />
    </AuthShell>
  );
}
