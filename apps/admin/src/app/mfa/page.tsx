import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Segundo factor' };

const ERRORS: Record<string, string> = {
  code: 'El código no es válido o ya venció. Probá con el que muestra ahora la app.',
  'no-factor': 'Tu cuenta no tiene el segundo factor activado. Activalo primero en la app GymBrOS (Seguridad).',
};

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Segundo factor</h1>
        <p className="text-sm text-muted-foreground">Escribí el código de 6 números de tu app de autenticación.</p>
      </div>
      <form action="/auth/mfa" method="post" className="grid gap-3">
        <label className="grid gap-1.5 text-sm">
          Código
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            required
            autoFocus
            className="h-9 rounded-md border px-3 tracking-widest"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {ERRORS[error] ?? ERRORS.code}
          </p>
        )}
        <button type="submit" className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground">
          Verificar
        </button>
      </form>
    </main>
  );
}
