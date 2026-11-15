import { z } from 'zod';

// "Mi progreso": medidas corporales de la persona. Son datos de salud: viajan cifradas y solo las ve su dueño.

export const BODY_SEXES = ['female', 'male'] as const;
export type BodySex = (typeof BODY_SEXES)[number];
export const bodySexSchema = z.enum(BODY_SEXES);

/** Centímetros, salvo `weight` que va en kilos. */
export type BodyMeasures = {
  height: number;
  weight: number;
  neck: number;
  chest: number;
  arm: number;
  waist: number;
  back: number;
};

export const BODY_LIMITS: Record<keyof BodyMeasures, { min: number; max: number; step: number }> = {
  height: { min: 120, max: 230, step: 0.5 },
  weight: { min: 30, max: 300, step: 0.1 },
  neck: { min: 20, max: 70, step: 0.5 },
  chest: { min: 50, max: 200, step: 0.5 },
  arm: { min: 15, max: 70, step: 0.5 },
  waist: { min: 40, max: 220, step: 0.5 },
  back: { min: 60, max: 200, step: 0.5 },
};

export const BODY_LABELS: Record<keyof BodyMeasures, { label: string; unit: 'cm' | 'kg'; help: string }> = {
  height: { label: 'Altura', unit: 'cm', help: 'Sin calzado, con la espalda contra la pared.' },
  weight: { label: 'Peso', unit: 'kg', help: 'A la mañana, con poca ropa y siempre en la misma balanza.' },
  neck: { label: 'Cuello', unit: 'cm', help: 'Con la cinta a mitad del cuello, sin apretar.' },
  chest: { label: 'Pecho', unit: 'cm', help: 'A la altura de las tetillas, después de soltar el aire.' },
  arm: { label: 'Brazo', unit: 'cm', help: 'Brazo relajado, a mitad del bíceps.' },
  waist: { label: 'Panza', unit: 'cm', help: 'A la altura del ombligo, sin meter la panza.' },
  back: {
    label: 'Espalda',
    unit: 'cm',
    help: 'Contorno de hombros: la cinta pasa por los dos hombros, con los brazos al costado.',
  },
};

export const BODY_DEFAULTS: Record<BodySex, BodyMeasures> = {
  male: { height: 175, weight: 78, neck: 38, chest: 100, arm: 33, waist: 88, back: 118 },
  female: { height: 162, weight: 60, neck: 32, chest: 90, arm: 27, waist: 72, back: 100 },
};

/** Versión del texto de consentimiento; subila cuando cambie el texto para volver a pedirlo. */
export const BODY_CONSENT_VERSION = 1;
export const BODY_PAYLOAD_VERSION = 1;

const WITH_ARTICLE: Record<keyof BodyMeasures, string> = {
  height: 'la altura',
  weight: 'el peso',
  neck: 'el cuello',
  chest: 'el pecho',
  arm: 'el brazo',
  waist: 'la panza',
  back: 'la espalda',
};

// 72.3 * 10 da 723.0000000000001: se compara con tolerancia en vez de con Number.isInteger.
// 1e-9 cubre el error de punto flotante (del orden de 1e-12 en estos rangos) y no deja pasar un 78.50000001.
const hasOneDecimal = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9;

// z.number() ya rechaza NaN, Infinity y strings.
function measure(key: keyof BodyMeasures) {
  const { min, max } = BODY_LIMITS[key];
  const range = `Revisá ${WITH_ARTICLE[key]}: entre ${min} y ${max} ${BODY_LABELS[key].unit}.`;
  return z
    .number(range)
    .min(min, range)
    .max(max, range)
    .refine(hasOneDecimal, `Revisá ${WITH_ARTICLE[key]}: usá un solo decimal.`);
}

export const bodyMeasuresSchema = z.object({
  height: measure('height'),
  weight: measure('weight'),
  neck: measure('neck'),
  chest: measure('chest'),
  arm: measure('arm'),
  waist: measure('waist'),
  back: measure('back'),
}) satisfies z.ZodType<BodyMeasures>;

// Ajustes de forma del maniquí: más o menos músculo y grasa por zona. Solo cambian cómo se ve la figura;
// no tocan las medidas ni los números de IMC, grasa y músculo.
export const BODY_ZONES = ['chest', 'abdomen', 'arms', 'legs'] as const;
export type BodyZone = (typeof BODY_ZONES)[number];
export const BODY_ZONE_LABELS: Record<BodyZone, string> = {
  chest: 'Pecho',
  abdomen: 'Abdomen',
  arms: 'Brazos',
  legs: 'Piernas',
};

export const BODY_SHAPE_MIN = -2;
export const BODY_SHAPE_MAX = 2;
/** Por zona, dos niveles enteros de -2 a 2. 0 = lo que el modelo deduce solo de las medidas. */
export type BodyShape = Record<BodyZone, { muscle: number; fat: number }>;

// Congelada entera: es el valor por defecto de todas las mediciones y nadie la puede mutar.
export const BODY_SHAPE_NEUTRAL = Object.freeze(
  Object.fromEntries(BODY_ZONES.map((zone) => [zone, Object.freeze({ muscle: 0, fat: 0 })])),
) as BodyShape;

const SHAPE_LEVEL_LABELS = ['Mucho menos', 'Menos', 'Normal', 'Más', 'Mucho más'];
/** El nombre del nivel; un valor fuera de rango se lee como "Normal". */
export const bodyShapeLevelLabel = (n: number) => SHAPE_LEVEL_LABELS[n - BODY_SHAPE_MIN] ?? 'Normal';

function shapeZone(zone: BodyZone) {
  // z.int() ya rechaza 1.5, NaN y strings.
  const level = (what: string) => {
    const message = `Revisá ${what} de ${BODY_ZONE_LABELS[zone].toLowerCase()}: elegí entre "Mucho menos" y "Mucho más".`;
    return z.int(message).min(BODY_SHAPE_MIN, message).max(BODY_SHAPE_MAX, message);
  };
  // Estricto: una clave de más (o "__proto__") invalida la forma en vez de ignorarse.
  return z.strictObject({ muscle: level('el músculo'), fat: level('la grasa') }, 'Revisá los ajustes de forma.');
}

export const bodyShapeSchema = z.strictObject(
  { chest: shapeZone('chest'), abdomen: shapeZone('abdomen'), arms: shapeZone('arms'), legs: shapeZone('legs') },
  'Revisá los ajustes de forma.',
) satisfies z.ZodType<BodyShape>;

export const isNeutralBodyShape = (shape: BodyShape) =>
  BODY_ZONES.every((zone) => shape[zone].muscle === 0 && shape[zone].fat === 0);

const NOTE_MAX = 280;
// Texto normal, con saltos de línea y tabulaciones. Los caracteres de control y los medios pares sueltos (surrogates)
// se escriben en el JSON como \u00XX, seis bytes cada uno: una nota de 280 pasaría los 2000 del cifrado que acepta la RPC.
const NOTE_TEXT = /^(?:[\t\n\r]|[^\p{Cc}\p{Cs}])*$/u;

export const bodyMeasurementInputSchema = bodyMeasuresSchema.extend({
  note: z
    .string()
    .trim()
    .max(NOTE_MAX, `Máximo ${NOTE_MAX} caracteres.`)
    .regex(NOTE_TEXT, 'La nota tiene caracteres que no se pueden guardar. Borralos y probá de nuevo.')
    .optional(),
  measuredOn: z.iso.date('Revisá la fecha.').optional(),
  shape: bodyShapeSchema.default(BODY_SHAPE_NEUTRAL),
});

export type BodyMeasurementInput = z.infer<typeof bodyMeasurementInputSchema>;

export const bodyReminderMonthsSchema = z.union([z.literal(1), z.literal(2)], 'Elegí cada 1 o cada 2 meses.');
export type BodyReminderMonths = z.infer<typeof bodyReminderMonthsSchema>;

const payloadSchema = bodyMeasuresSchema.extend({
  v: z.literal(BODY_PAYLOAD_VERSION),
  note: z.string().max(NOTE_MAX).nullish(),
  // Se valida aparte: una forma rota no puede volver ilegible la medición.
  shape: z.unknown().optional(),
});

const MEASURE_KEYS = Object.keys(BODY_LIMITS) as (keyof BodyMeasures)[];

/**
 * El texto en claro que el servidor cifra: {"v":1,"height":175,...,"note":"opcional","shape":{...}}.
 * "shape" va solo si algún ajuste no es 0: las mediciones sin ajustes quedan igual que antes.
 */
export function encodeBodyPayload(m: BodyMeasures, note?: string | null, shape?: BodyShape | null): string {
  // Se copian solo las siete medidas: `m` puede traer de más (la fecha del formulario, por ejemplo).
  const payload: Record<string, number | string | BodyShape> = { v: BODY_PAYLOAD_VERSION };
  for (const key of MEASURE_KEYS) payload[key] = m[key];
  const trimmed = note?.trim();
  if (trimmed) payload.note = trimmed;
  if (shape && !isNeutralBodyShape(shape)) {
    // Igual que con las medidas: solo las cuatro zonas y sus dos niveles, en orden fijo.
    payload.shape = Object.fromEntries(
      BODY_ZONES.map((zone) => [zone, { muscle: shape[zone].muscle, fat: shape[zone].fat }]),
    ) as BodyShape;
  }
  return JSON.stringify(payload);
}

/**
 * Lo inverso, sobre el texto ya descifrado. Devuelve null si no se puede leer: nunca lanza.
 * Sin "shape" (las mediciones viejas) o con un "shape" inválido, la forma es la neutra y la medición se lee igual.
 */
export function decodeBodyPayload(
  text: string,
): { measures: BodyMeasures; note: string | null; shape: BodyShape } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { v: _v, note, shape: rawShape, ...measures } = parsed.data;
  const shape = bodyShapeSchema.safeParse(rawShape);
  return { measures, note: note || null, shape: shape.success ? shape.data : BODY_SHAPE_NEUTRAL };
}
