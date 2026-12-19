import type { Metadata } from 'next';
import { Button, Input, Label } from '@gymbros/ui';
import { AuthFrame } from '@/components/auth-frame';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthFrame title="Entrá al panel" lead="Con tu email y tu contraseña. Después te pedimos el código del segundo factor.">
      <form action="/auth/login" method="post" className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" required autoComplete="email" inputMode="email" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">Contraseña</Label>
          <Input id="password" name="password" type="password" required autoComplete="current-password" />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error === 'servicio'
              ? 'No pudimos entrar ahora. Probá en unos minutos.'
              : 'Email o contraseña incorrectos.'}
          </p>
        )}
        <Button type="submit" variant="brand" className="mt-1">
          Entrar
        </Button>
      </form>
    </AuthFrame>
  );
}
