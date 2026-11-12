import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell } from '@/components/auth-shell';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Recuperar contraseña" lead="Te mandamos un link para crear una contraseña nueva.">
      <ForgotPasswordForm />
      <Link className="w-fit text-sm font-medium underline underline-offset-4" href="/login">
        Volver a entrar
      </Link>
    </AuthShell>
  );
}
