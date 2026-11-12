import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">
        GymBrOS <span className="text-highlight">Admin</span>
      </h1>
      <form action="/auth/login" method="post" className="grid gap-3">
        <label className="grid gap-1.5 text-sm">
          Email
          <input name="email" type="email" required autoComplete="email" className="h-9 rounded-md border px-3" />
        </label>
        <label className="grid gap-1.5 text-sm">
          Contraseña
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="h-9 rounded-md border px-3"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Email o contraseña incorrectos.
          </p>
        )}
        <button type="submit" className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground">
          Entrar
        </button>
      </form>
    </main>
  );
}
