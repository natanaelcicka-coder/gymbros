import { z } from 'zod';
import { gymToday, monthsBefore } from '../format';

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

type BodyRange = Record<keyof BodyMeasures, { min: number; max: number }>;

/** Lo que se puede cargar y guardar (decisión del dueño del 15/11/2026): deslizadores, campos y validación al guardar. */
export const BODY_LIMITS: Record<keyof BodyMeasures, { min: number; max: number; step: number }> = {
  height: { min: 135, max: 215, step: 0.5 },
  weight: { min: 35, max: 250, step: 0.1 },
  neck: { min: 26, max: 56, step: 0.5 },
  chest: { min: 68, max: 165, step: 0.5 },
  arm: { min: 18, max: 58, step: 0.5 },
  waist: { min: 50, max: 175, step: 0.5 },
  back: { min: 80, max: 165, step: 0.5 },
};

/**
 * Los rangos de antes del 15/11/2026: con ellos se leen las mediciones guardadas y se calculan IMC, grasa y músculo.
 * Una medición vieja fuera de BODY_LIMITS se sigue viendo en el historial; recién al volver a guardar se pide corregirla.
 */
export const BODY_STORED_LIMITS: BodyRange = {
  height: { min: 120, max: 230 },
  weight: { min: 30, max: 300 },
  neck: { min: 20, max: 70 },
  chest: { min: 50, max: 200 },
  arm: { min: 15, max: 70 },
  waist: { min: 40, max: 220 },
  back: { min: 60, max: 200 },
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
    help: 'Contorno de hombros: rodeá el cuerpo entero por lo más ancho de los hombros, con los brazos al costado. No es solo la espalda.',
  },
};

export const BODY_DEFAULTS: Record<BodySex, BodyMeasures> = {
  male: { height: 175, weight: 78, neck: 38, chest: 100, arm: 33, waist: 88, back: 118 },
  female: { height: 162, weight: 60, neck: 32, chest: 90, arm: 27, waist: 72, back: 100 },
};

/** Versión del texto de consentimiento; subila cuando cambie el texto para volver a pedirlo. */
export const BODY_CONSENT_VERSION = 1;
export const BODY_PAYLOAD_VERSION = 1;

/** El nombre de cada medida con su artículo, para armar frases ("Revisá la espalda"). */
export const BODY_WITH_ARTICLE: Record<keyof BodyMeasures, string> = {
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
function measure(key: keyof BodyMeasures, limits: BodyRange) {
  const { min, max } = limits[key];
  const range = `Revisá ${BODY_WITH_ARTICLE[key]}: entre ${min} y ${max} ${BODY_LABELS[key].unit}.`;
  return z
    .number(range)
    .min(min, range)
    .max(max, range)
    .refine(hasOneDecimal, `Revisá ${BODY_WITH_ARTICLE[key]}: usá un solo decimal.`);
}

const measuresSchema = (limits: BodyRange) =>
  z.object({
    height: measure('height', limits),
    weight: measure('weight', limits),
    neck: measure('neck', limits),
    chest: measure('chest', limits),
    arm: measure('arm', limits),
    waist: measure('waist', limits),
    back: measure('back', limits),
  }) satisfies z.ZodType<BodyMeasures>;

/** Lo que se carga y se guarda desde ahora. */
export const bodyMeasuresSchema = measuresSchema(BODY_LIMITS);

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

// "Más partes" (decisión del dueño del 15/11/2026): un solo control por parte, que no tiene medida propia. Glúteos,
// cadera y pantorrillas cambian el volumen; el busto (solo en la figura femenina) cambia su tamaño en la figura: la
// mitad del cambio la compensa el tórax y la otra mitad agranda o achica el contorno de la figura (el número de pecho
// guardado no cambia). Cintura, hombros y cuello no tienen control: los manejan las medidas.
// El orden de este arreglo es el de los datos (no se cambia); el de la pantalla, el de bodyExtrasFor.
export const BODY_EXTRAS = ['glutes', 'hips', 'calves', 'bust'] as const;
export type BodyExtra = (typeof BODY_EXTRAS)[number];
/** label: lo que se ve; name: el nombre del control para el lector de pantalla y el error del servidor. */
export const BODY_EXTRA_LABELS: Record<BodyExtra, { label: string; name: string }> = {
  glutes: { label: 'Glúteos', name: 'Tamaño de los glúteos' },
  hips: { label: 'Cadera', name: 'Ancho de la cadera' },
  calves: { label: 'Pantorrillas', name: 'Tamaño de las pantorrillas' },
  bust: { label: 'Busto', name: 'Tamaño del busto' },
};
/**
 * Las partes que se ofrecen para cada figura, en el orden de la pantalla: en la femenina el busto va primero (es lo
 * que más se pide y quedaba último, detrás de glúteos, cadera y pantorrillas); la masculina no tiene busto.
 */
const FEMALE_EXTRAS: readonly BodyExtra[] = ['bust', 'glutes', 'hips', 'calves'];
const MALE_EXTRAS: readonly BodyExtra[] = ['glutes', 'hips', 'calves'];
export const bodyExtrasFor = (sex: BodySex): readonly BodyExtra[] => (sex === 'female' ? FEMALE_EXTRAS : MALE_EXTRAS);

export const BODY_SHAPE_MIN = -2;
export const BODY_SHAPE_MAX = 2;
/**
 * Por zona, dos niveles enteros de -2 a 2; por cada parte de "Más partes", uno. 0 = lo que el modelo deduce solo de
 * las medidas. Sin `extras` (las mediciones de antes) todas las partes valen 0.
 */
export type BodyShape = BodyShapeZones & { extras?: Record<BodyExtra, number> };
/** Las cuatro zonas solas, sin "Más partes". */
export type BodyShapeZones = Record<BodyZone, { muscle: number; fat: number }>;

// Congelada entera: es el valor por defecto de todas las mediciones y nadie la puede mutar.
export const BODY_SHAPE_NEUTRAL: BodyShape = Object.freeze(
  Object.fromEntries(BODY_ZONES.map((zone) => [zone, Object.freeze({ muscle: 0, fat: 0 })])) as BodyShapeZones,
);

/** El nivel de una parte de "Más partes" (sin el bloque, 0). */
export const bodyExtraLevel = (shape: BodyShape, extra: BodyExtra) => shape.extras?.[extra] ?? 0;

const SHAPE_LEVEL_LABELS = ['Mucho menos', 'Menos', 'Normal', 'Más', 'Mucho más'];
/** El nombre del nivel; un valor fuera de rango se lee como "Normal". */
export const bodyShapeLevelLabel = (n: number) => SHAPE_LEVEL_LABELS[n - BODY_SHAPE_MIN] ?? 'Normal';

// z.int() ya rechaza 1.5, NaN y strings.
function shapeLevel(what: string) {
  const message = `Revisá ${what}: elegí entre "Mucho menos" y "Mucho más".`;
  return z.int(message).min(BODY_SHAPE_MIN, message).max(BODY_SHAPE_MAX, message);
}

function shapeZone(zone: BodyZone) {
  const name = BODY_ZONE_LABELS[zone].toLowerCase();
  // Estricto: una clave de más (o "__proto__") invalida la forma en vez de ignorarse.
  return z.strictObject(
    { muscle: shapeLevel(`el músculo de ${name}`), fat: shapeLevel(`la grasa de ${name}`) },
    'Revisá los ajustes de forma.',
  );
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
// "Revisá el tamaño de los glúteos": los cuatro nombres empiezan con "Tamaño" o "Ancho".
export const bodyShapeExtrasSchema = z.strictObject(
  Object.fromEntries(
    BODY_EXTRAS.map((extra) => [extra, shapeLevel(`el ${lowerFirst(BODY_EXTRA_LABELS[extra].name)}`)]),
  ) as Record<BodyExtra, ReturnType<typeof shapeLevel>>,
  'Revisá los ajustes de forma.',
);

const ZONE_SCHEMAS = {
  chest: shapeZone('chest'),
  abdomen: shapeZone('abdomen'),
  arms: shapeZone('arms'),
  legs: shapeZone('legs'),
};
// Las cuatro zonas solas: al leer una medición se validan aparte de "Más partes" (ver readShape).
const shapeZonesSchema = z.strictObject(ZONE_SCHEMAS, 'Revisá los ajustes de forma.');

export const bodyShapeSchema = z.strictObject(
  { ...ZONE_SCHEMAS, extras: bodyShapeExtrasSchema.optional() },
  'Revisá los ajustes de forma.',
) satisfies z.ZodType<BodyShape>;

export const isNeutralBodyShape = (shape: BodyShape) =>
  BODY_ZONES.every((zone) => shape[zone].muscle === 0 && shape[zone].fat === 0) &&
  BODY_EXTRAS.every((extra) => bodyExtraLevel(shape, extra) === 0);

/** Mismos niveles en las ocho posiciones y en las cuatro partes (una parte que falta vale 0). */
export const sameBodyShape = (a: BodyShape, b: BodyShape) =>
  a === b ||
  (BODY_ZONES.every((zone) => a[zone].muscle === b[zone].muscle && a[zone].fat === b[zone].fat) &&
    BODY_EXTRAS.every((extra) => bodyExtraLevel(a, extra) === bodyExtraLevel(b, extra)));

/** La forma que vale para esa figura: en la masculina no hay busto, así que cuenta como 0. */
export function bodyShapeFor(sex: BodySex, shape: BodyShape): BodyShape {
  if (sex === 'female' || !bodyExtraLevel(shape, 'bust')) return shape;
  return { ...shape, extras: { ...shape.extras!, bust: 0 } };
}

/** La fecha más vieja que acepta `log_my_body_measurement`: hoy menos 10 años (03 §5.14). */
export const bodyOldestDate = (today: string) => monthsBefore(today, 120);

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
  measuredOn: z.iso
    .date('Revisá la fecha.')
    // Con mensaje propio: la RPC la rechaza igual, pero con un "Revisá los datos ingresados" que no dice qué dato.
    .refine((date) => date >= bodyOldestDate(gymToday()), 'Revisá la fecha: no puede ser de hace más de 10 años.')
    .optional(),
  shape: bodyShapeSchema.default(BODY_SHAPE_NEUTRAL),
});

export type BodyMeasurementInput = z.infer<typeof bodyMeasurementInputSchema>;

export const bodyReminderMonthsSchema = z.union([z.literal(1), z.literal(2)], 'Elegí cada 1 o cada 2 meses.');
export type BodyReminderMonths = z.infer<typeof bodyReminderMonthsSchema>;

// Con los rangos de antes: una medición guardada fuera del rango nuevo no puede desaparecer del historial.
const payloadSchema = measuresSchema(BODY_STORED_LIMITS).extend({
  v: z.literal(BODY_PAYLOAD_VERSION),
  note: z.string().max(NOTE_MAX).nullish(),
  // Se valida aparte: una forma rota no puede volver ilegible la medición.
  shape: z.unknown().optional(),
});

const MEASURE_KEYS = Object.keys(BODY_LIMITS) as (keyof BodyMeasures)[];

/**
 * El texto en claro que el servidor cifra: {"v":1,"height":175,...,"note":"opcional","shape":{...}}.
 * "shape" va solo si algún ajuste no es 0: las mediciones sin ajustes quedan igual que antes. Adentro, "extras" (las
 * partes de "Más partes") va solo si alguna no es 0.
 */
export function encodeBodyPayload(m: BodyMeasures, note?: string | null, shape?: BodyShape | null): string {
  // Se copian solo las siete medidas: `m` puede traer de más (la fecha del formulario, por ejemplo).
  const payload: Record<string, number | string | BodyShape> = { v: BODY_PAYLOAD_VERSION };
  for (const key of MEASURE_KEYS) payload[key] = m[key];
  const trimmed = note?.trim();
  if (trimmed) payload.note = trimmed;
  if (shape && !isNeutralBodyShape(shape)) {
    // Igual que con las medidas: solo las cuatro zonas y sus dos niveles, y las cuatro partes, en orden fijo.
    const out: BodyShape = Object.fromEntries(
      BODY_ZONES.map((zone) => [zone, { muscle: shape[zone].muscle, fat: shape[zone].fat }]),
    ) as BodyShapeZones;
    if (BODY_EXTRAS.some((extra) => bodyExtraLevel(shape, extra) !== 0)) {
      out.extras = Object.fromEntries(BODY_EXTRAS.map((extra) => [extra, bodyExtraLevel(shape, extra)])) as Record<
        BodyExtra,
        number
      >;
    }
    payload.shape = out;
  }
  return JSON.stringify(payload);
}

/** La forma guardada: las zonas y "Más partes" se validan cada una por su lado, y la que no valida vale 0. */
function readShape(raw: unknown): BodyShape {
  if (typeof raw !== 'object' || raw === null) return BODY_SHAPE_NEUTRAL;
  // El resto copia también una clave propia "__proto__" (sin tocar el prototipo): el esquema estricto la rechaza.
  const { extras, ...rest } = raw as Record<string, unknown>;
  const zones = shapeZonesSchema.safeParse(rest);
  const more = bodyShapeExtrasSchema.safeParse(extras);
  const base = zones.success ? zones.data : BODY_SHAPE_NEUTRAL;
  return more.success && BODY_EXTRAS.some((extra) => more.data[extra] !== 0) ? { ...base, extras: more.data } : base;
}

/**
 * Lo inverso, sobre el texto ya descifrado. Devuelve null si no se puede leer: nunca lanza.
 * Sin "shape" (las mediciones viejas) o con un "shape" inválido, la forma es la neutra y la medición se lee igual. Lo
 * mismo con "extras": sin el bloque, o con uno inválido, las cuatro partes valen 0 y las zonas se leen igual.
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
  return { measures, note: note || null, shape: readShape(rawShape) };
}
