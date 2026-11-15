import { BODY_STORED_LIMITS, type BodyMeasures, type BodySex } from '../schemas/body';

// Estimaciones a partir de la cinta métrica. Orientan; no reemplazan una medición profesional.

/** Aviso que acompaña SIEMPRE a estos números (pedido del dueño, 14/11/2026): un solo texto para todas las pantallas. */
export const BODY_ESTIMATE_NOTICE =
  'Estos números son una estimación a partir de tus medidas. No son un resultado clínico comprobado: para un valor preciso, consultá a un nutricionista.';

export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obesity';

export const BMI_CATEGORY_LABEL: Record<BmiCategory, string> = {
  underweight: 'Bajo peso',
  normal: 'Peso normal',
  overweight: 'Sobrepeso',
  obesity: 'Obesidad',
};

const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Fuera de rango (o NaN, con el campo a medio escribir) se acota: así ninguna cuenta da NaN ni Infinity.
// Con los rangos de lo guardado: los números de una medición vieja no cambian porque se angostó lo que se puede cargar.
function bounded(key: keyof BodyMeasures, value: number): number {
  const { min, max } = BODY_STORED_LIMITS[key];
  return Number.isFinite(value) ? clamp(value, min, max) : min;
}

// IMC con seis decimales: los justos para borrar el ruido de punto flotante (64 kg y 160 cm dan 24,999999999999996 y son 25).
function preciseBmi(height: number, weight: number): number {
  const meters = height / 100;
  return Math.round((weight / (meters * meters)) * 1e6) / 1e6;
}

/** IMC = peso (kg) / altura (m)², con un decimal. */
export function bodyMassIndex(m: Pick<BodyMeasures, 'height' | 'weight'>): number {
  return round1(preciseBmi(bounded('height', m.height), bounded('weight', m.weight)));
}

/**
 * Cortes de la OMS para adultos: 18,5 / 25 / 30. Va con el IMC sin redondear a un decimal (24,98 es peso normal
 * aunque se muestre 25,0): para clasificar unas medidas usá `estimateBodyComposition`.
 */
export function bmiCategory(bmi: number): BmiCategory {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 25) return 'normal';
  if (bmi < 30) return 'overweight';
  return 'obesity';
}

// Fracción de la masa magra que es músculo esquelético.
// atajo: aproximación gruesa (orden de magnitud de Janssen et al. 2000); mejorarla cuando haya bioimpedancia o pliegues.
const MUSCLE_OF_LEAN: Record<BodySex, number> = { male: 0.54, female: 0.49 };

const FAT_PCT_MIN = 3;
const FAT_PCT_MAX = 60;

export function estimateBodyComposition(
  sex: BodySex,
  m: BodyMeasures,
): {
  bmi: number;
  category: BmiCategory;
  fatPct: number;
  fatKg: number;
  leanKg: number;
  musclePct: number;
  muscleKg: number;
} {
  const height = bounded('height', m.height);
  const weight = bounded('weight', m.weight);
  const waist = bounded('waist', m.waist);
  const neck = bounded('neck', m.neck);

  // RFM, masa grasa relativa (Woolcott & Bergman 2018): 64 − 20·altura/cintura en hombres, 76 − 20·altura/cintura en mujeres.
  const rfm = (sex === 'male' ? 64 : 76) - (20 * height) / waist;
  let fat = rfm;
  // atajo: en mujeres va solo RFM, porque la fórmula Navy de mujer necesita la cadera y no la pedimos; sumarla si se agrega esa medida.
  if (sex === 'male' && waist - neck > 0) {
    // US Navy, hombres (Hodgdon & Beckett 1984): 495 / (1,0324 − 0,19077·log10(cintura − cuello) + 0,15456·log10(altura)) − 450.
    const navy = 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(height)) - 450;
    // Navy se acota antes de promediar: con la panza casi igual al cuello da −100 % y arrastraría el promedio al piso.
    fat = (clamp(navy, FAT_PCT_MIN, FAT_PCT_MAX) + rfm) / 2;
  }

  // La categoría sale del IMC sin redondear a un decimal: 24,98 es peso normal aunque se muestre 25,0.
  const category = bmiCategory(preciseBmi(height, weight));
  // Cada valor sale del anterior ya redondeado: lo que se muestra cierra (grasa + magra = peso).
  const bmi = bodyMassIndex({ height, weight });
  const fatPct = round1(clamp(fat, FAT_PCT_MIN, FAT_PCT_MAX));
  const fatKg = round1((weight * fatPct) / 100);
  const leanKg = round1(weight - fatKg);
  const muscleKg = round1(leanKg * MUSCLE_OF_LEAN[sex]);
  const musclePct = round1((muscleKg / weight) * 100);

  return { bmi, category, fatPct, fatKg, leanKg, musclePct, muscleKg };
}
