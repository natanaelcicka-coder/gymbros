import { describe, expect, it } from 'vitest';
import { workoutSetSchema } from './workout';

describe('Series durante el entrenamiento', () => {
  it.each([
    ['12,5', 12.5],
    ['1.125', 1.125],
    [' 40 ', 40],
    ['', 0],
    ['0', 0],
  ] as const)('interpreta %s kg y repeticiones enteras', (kg, expected) => {
    expect(workoutSetSchema.parse({ kg, reps: '08' })).toEqual({ kg: expected, reps: 8 });
  });
  it.each(['-5', '0,1.2', 'NaN', '1e3', '0.0001', '4,', ' ', '10000'])(
    'rechaza cantidades de repeticiones inválidas (%s)',
    (reps) => {
      expect(workoutSetSchema.safeParse({ kg: '10', reps }).success).toBe(false);
    },
  );
  it.each(['-3', '1,2.5', 'NaN', '1e4', '4,0011', '4.', '10000'])(
    'no permite cargas ambiguas ni negativas (%s)',
    (kg) => {
      expect(workoutSetSchema.safeParse({ kg, reps: '10' }).success).toBe(false);
    },
  );
  it('rechaza cero repeticiones', () => {
    expect(workoutSetSchema.safeParse({ kg: '0', reps: '0' }).success).toBe(false);
  });
});
