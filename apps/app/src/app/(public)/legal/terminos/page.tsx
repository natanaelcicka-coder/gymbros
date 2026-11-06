import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Términos' };

// Atajo: texto provisorio hasta que el dueño cargue los términos revisados por su abogado
// (07_TAREAS_HUMANAS). La versión que acepta cada persona se guarda en profiles.
export default function TermsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Términos y condiciones</h1>
      <p className="text-sm">
        Versión provisoria {process.env.TERMS_VERSION ?? '2026-11-01'}. GymBrOS es el software que usa tu gimnasio para
        registrar tus cuotas y tu asistencia. Tu gimnasio es el responsable de los datos que carga y de lo que te cobra;
        GymBrOS no procesa pagos de socios.
      </p>
      <p className="text-sm text-muted-foreground">
        El texto definitivo lo define el responsable del producto antes del piloto.
      </p>
    </main>
  );
}
