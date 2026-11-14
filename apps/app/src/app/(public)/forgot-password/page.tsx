import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNextPath } from '@gymbros/core';
import { AuthShell } from '@/components/auth-shell';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next, '');
  return (
    <AuthShell title="Recuperar contraseña" lead="Te mandamos un link para crear una contraseña nueva.">
      <ForgotPasswordForm next={next} />
      <Link
        className="w-fit text-sm font-medium underline underline-offset-4"
        href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
      >
        Volver a entrar
      </Link>
    </AuthShell>
  );
}
