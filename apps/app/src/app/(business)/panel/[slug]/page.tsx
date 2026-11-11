import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Primeros pasos' };

const STEPS = [
  'Crear tu primer plan (mensual, semanal o por días).',
  'Cargar socios de a uno o con una planilla.',
  'Contar cómo te pagan: alias o CBU.',
  'Poner el QR de check-in en una tablet de la recepción.',
];

// Atajo: los pasos se tildan solos cuando existan las pantallas de planes, socios y check-in.
export default function GymHomePage() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Primeros pasos</h1>
        <p className="text-sm text-muted-foreground">Un gimnasio vacío no sirve: hagamos lo mínimo para cobrar.</p>
      </div>

      <ol className="grid gap-2">
        {STEPS.map((step, index) => (
          <li key={step} className="flex items-center gap-3 rounded-2xl border bg-card p-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-brand-foreground">
              {index + 1}
            </span>
            <span className="text-sm">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
