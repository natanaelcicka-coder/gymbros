import type { Metadata } from 'next';
import { ExerciseLibrary } from '@/components/exercises/library';

export const metadata: Metadata = { title: 'Ejercicios' };

export default function ExercisesPage() {
  return <ExerciseLibrary />;
}
