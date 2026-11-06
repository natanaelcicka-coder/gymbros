import type { Metadata } from "next";
import Link from "next/link";
import { safeNextPath } from "@gymbros/core";
import { SignUpForm } from "./signup-form";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const safeNext = safeNextPath(next, "");

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Creá tu cuenta</h1>
        <p className="text-sm text-muted-foreground">
          Después te pedimos tu nombre y tu teléfono.
        </p>
      </div>
      <SignUpForm next={safeNext} />
      <p className="text-sm text-muted-foreground">
        ¿Ya tenés cuenta?{" "}
        <Link
          className="underline"
          href={
            safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"
          }
        >
          Entrá
        </Link>
      </p>
    </main>
  );
}
