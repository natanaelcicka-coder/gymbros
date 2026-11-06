import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function ForgotPasswordPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Recuperar contraseña</h1>
        <p className="text-sm text-muted-foreground">
          Te mandamos un link para crear una contraseña nueva.
        </p>
      </div>
      <ForgotPasswordForm />
      <Link className="text-sm underline" href="/login">
        Volver a entrar
      </Link>
    </main>
  );
}
