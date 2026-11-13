import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNextPath } from '@gymbros/core';
import { AuthShell } from '@/components/auth-shell';
import { SignUpForm } from './signup-form';

export const metadata: Metadata = { title: 'Crear cuenta' };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = safeNextPath(next, '');

  return (
    <AuthShell
      title="Creá tu cuenta"
      lead={
        <>
          Después te pedimos <span className="text-highlight">tu nombre y tu teléfono</span>.
        </>
      }
    >
      <SignUpForm next={safeNext} />
      <p className="text-center text-sm text-muted-foreground">
        ¿Ya tenés cuenta?{' '}
        <Link
          className="font-semibold text-foreground underline underline-offset-4"
          href={safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login'}
        >
          Entrá
        </Link>
      </p>
    </AuthShell>
  );
}
