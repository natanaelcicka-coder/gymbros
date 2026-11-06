import type { Metadata } from 'next';
import { CreateGymForm } from './create-gym-form';

export const metadata: Metadata = { title: 'Nuevo gimnasio' };

export default function NewGymPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Creá tu gimnasio</h1>
        <p className="text-sm text-muted-foreground">Con esto ya podés cargar planes y socios.</p>
      </div>
      <CreateGymForm />
    </main>
  );
}
