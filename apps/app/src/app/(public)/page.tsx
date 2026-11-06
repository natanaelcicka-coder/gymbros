import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@gymbros/ui";

export const metadata: Metadata = { title: "GymBrOS" };

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold">GymBrOS</h1>
        <p className="text-muted-foreground">
          Tus cuotas, tu check-in y los avisos de tu gimnasio, en el celular.
        </p>
      </div>
      <div className="grid gap-2">
        <Button asChild>
          <Link href="/signup">Soy dueño de un gimnasio</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/login">Ya tengo cuenta</Link>
        </Button>
      </div>
    </main>
  );
}
