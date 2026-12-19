import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ExerciseLibrary } from '@/components/exercises/library';

export const metadata: Metadata = { title: 'Ejercicios' };

export default function ExercisesPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-3 md:px-8">
      <Link
        href="/inicio"
        className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden className="size-4" /> Inicio
      </Link>
      <ExerciseLibrary />
    </main>
  );
}
