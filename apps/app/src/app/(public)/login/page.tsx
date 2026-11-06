import type { Metadata } from "next";
import Link from "next/link";
import { safeNextPath } from "@gymbros/core";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  const safeNext = safeNextPath(next, "");

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Entrá a GymBrOS</h1>
        <p className="text-sm text-muted-foreground">
          Con tu email y contraseña, o con Google.
        </p>
      </div>

      {error === "link" && (
        <p role="alert" className="text-sm text-destructive">
          El link no es válido o ya venció. Probá de nuevo o pedí uno nuevo.
        </p>
      )}

      <LoginForm next={safeNext} />

      <div className="grid gap-2 text-sm">
        <Link className="underline" href="/forgot-password">
          Olvidé mi contraseña
        </Link>
        <p className="text-muted-foreground">
          ¿No tenés cuenta?{" "}
          <Link
            className="underline"
            href={
              safeNext
                ? `/signup?next=${encodeURIComponent(safeNext)}`
                : "/signup"
            }
          >
            Crear una
          </Link>
        </p>
      </div>
    </main>
  );
}
