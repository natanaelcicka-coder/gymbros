import type { Metadata } from "next";
import { Button } from "@gymbros/ui";
import { signOut } from "@/server/actions/auth";

export const metadata: Metadata = { title: "Inicio" };

// Atajo: por ahora es el estado vacío de T34; las tarjetas llegan con las pantallas del deportista.
export default function InicioPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
      <p className="text-sm text-muted-foreground">
        Pedile a tu gimnasio el link o el QR para vincularte. Cuando lo
        escanees, acá vas a ver tus cuotas y tu check-in.
      </p>
      <form action={signOut}>
        <Button type="submit" variant="outline">
          Cerrar sesión
        </Button>
      </form>
    </main>
  );
}
