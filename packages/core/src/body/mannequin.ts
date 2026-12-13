// Maniquí humano paramétrico para "Mi progreso". Sin DOM y sin three: solo números y arrays tipados.
//
// 1) La plantilla de cada sexo es un cuerpo real exportado con Blender (tools/body-model: Human Base Meshes de Blender
//    Studio, CC0): 43.434 vértices, 86.856 triángulos, una región por vértice (cabeza, cuello, pecho, glúteos...), los
//    huesos de la pose y la oclusión ambiental. El detalle fino (la cara, las manos, los pliegues) va en un mapa de
//    normales que aplica el visor. Al cargarla, buildTemplate() saca de la malla todo lo que la deformación necesita:
//    alturas de referencia (tobillo, rodilla, ombligo, tetillas, axila, cuello...), el marco del brazo, el peso "brazo",
//    el relieve muscular, los patrones de forma y los anillos de medición. Se arma en tandas cortas y queda en caché.
// 2) En vivo, createMannequin().deform(medidas) deforma esa malla por regiones y resuelve cada factor para que el
//    perímetro MEDIDO sobre la malla coincida con lo pedido. Escribe siempre sobre los mismos buffers, y recalcula las
//    normales sobre la malla deformada (el mapa de normales la sigue).
// 3) measure() vuelve a cortar la malla final con planos, sin usar nada del calibrador: es la medida "honesta".
// La forma por zona (músculo y grasa, mannequin-shape.ts) entra en el paso 2: corre la superficie antes de escalar, así
// que el calibrador resuelve los perímetros con la forma ya puesta.
//
// Unidades internas: metros. Medidas de entrada y salida: cm y kg. Eje Y hacia arriba, el cuerpo mira a +Z.
// Sobre los `!` de los accesos a arrays, ver la nota al principio de mannequin-mesh.ts.
import {
  BODY_DEFAULTS,
  BODY_EXTRAS,
  BODY_LIMITS,
  BODY_SHAPE_MAX,
  BODY_SHAPE_MIN,
  BODY_ZONES,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '../schemas/body';
import { ANSUR, ansurPredict } from './anthro';
import {
  clamp,
  diffuse,
  hullPerimeterAtY,
  loopLength,
  mix,
  neighbors,
  pickLoop,
  signedVolume,
  sliceLoops,
  smoothStep3,
  smoothstep,
  splineWeights,
  vertexNormals,
  type Loop,
  type Neighbors,
  type SplineWeights,
} from './mannequin-mesh';
import { fetchMannequinModel, parseBodyModel, type BodyModel } from './mannequin-model';
import {
  SHAPE_EXTRAS,
  bustLobeAt,
  bustOffset,
  SHAPE_ZONES,
  buildShapeFields,
  extraPatterns,
  fitBustWall,
  type ShapeData,
  type ShapeGeometry,
} from './mannequin-shape';
import { contourWeight, plausibleBody } from './plausibility';

export { MannequinLoadError, fetchMannequinModel, mannequinAsset } from './mannequin-model';

type MeasureKey = keyof BodyMeasures;
const MEASURE_KEYS = Object.keys(BODY_LIMITS) as MeasureKey[];

/** Lo que se puede medir sobre la malla (el peso no es una medida de la figura). */
export type MannequinMeasured = Record<Exclude<MeasureKey, 'weight'>, number>;
/** Caja del cuerpo deformado, en metros. El cuerpo es simétrico en x y apoya en y = 0. */
export type MannequinBounds = { yMin: number; yMax: number; xMax: number; zMin: number; zMax: number };

// Nudos de altura: en cada uno se fija un factor de escala (ancho, fondo adelante, fondo atrás).
const K = {
  foot: 0,
  ankle: 1,
  calf: 2,
  knee: 3,
  thigh: 4,
  crotch: 5,
  hip: 6,
  lowBelly: 7,
  waist: 8,
  underbust: 9,
  chest: 10,
  armpit: 11,
  shoulder: 12,
  shoulderTop: 13,
  trap: 14,
  neck: 15,
  neckTop: 16,
  jaw: 17,
  top: 18,
} as const;

// Regiones del .bin que usa el maniquí (el orden del archivo puede cambiar: se buscan por nombre).
const REGION_NAMES = [
  'head',
  'neck',
  'chest',
  'abdomen',
  'pelvis',
  'glute_l',
  'glute_r',
  'upper_arm_l',
  'upper_arm_r',
  'forearm_l',
  'forearm_r',
  'hand_l',
  'hand_r',
  'thigh_l',
  'thigh_r',
  'calf_l',
  'calf_r',
  'foot_l',
  'foot_r',
] as const;
type RegionName = (typeof REGION_NAMES)[number];
const BONE_NAMES = ['upper_arm_l', 'forearm_l', 'hand_l', 'thigh_l', 'shin_l'] as const;

/**
 * Punto de prueba del brazo: distancia al hombro (m), holgura que tiene que quedar contra el tronco (m) y el borde de
 * adentro del corte del brazo: en cada fondo dz (m, desde el eje), cuánto se aparta del eje hacia el cuerpo (din < 0).
 */
type ArmProbe = { t: number; gap: number; dz: readonly number[]; din: readonly number[] };

/** Anillo de medición: un lazo de aristas de la plantilla que se sigue midiendo después de deformar. */
type Ring = Loop & { verts: Int32Array; len0: number };
type RingKey = 'neck' | 'chest' | 'waist' | 'hip' | 'thigh' | 'calf' | 'arm';

/**
 * Alturas de referencia de la plantilla (m): las saca buildTemplate de la malla, las regiones y los huesos. headBottom
 * es el mentón (lo más bajo de la cabeza) y jugular, la horquilla del esternón (lo más bajo del cuello por delante).
 */
export type MannequinLevels = Record<Exclude<keyof typeof K, 'foot' | 'top'>, number> & {
  headBottom: number;
  jugular: number;
};

export type MannequinTemplate = {
  sex: BodySex;
  /** Vértices para dibujar (con los duplicados de las costuras de UV) y triángulos sobre ellos. */
  vertexCount: number;
  triangleCount: number;
  index: Uint16Array | Uint32Array;
  /** Coordenadas de textura del mapa de normales (v hacia arriba), por vértice para dibujar. */
  uv: Float32Array;
  /** Tangente MikkTSpace de la plantilla (xyz + signo), por vértice para dibujar: la del horneado del mapa. */
  tangent: Float32Array;
  /** Oclusión ambiental horneada en Blender: un gris por vértice para dibujar (RGB, 0-255). */
  occlusion: Uint8Array;
  /** Avisos del autochequeo; vacío = la plantilla salió bien. */
  checks: string[];
  buildMs: number;
  volumeL: number;

  // --- Datos internos de la deformación (no son parte del contrato) ---
  /** Vértices únicos: todos los arrays de abajo son por vértice único; el nu + k copia al dup[k]. */
  uniqueCount: number;
  dup: Uint32Array;
  /** Triángulos sobre los vértices únicos (para cortar y para las normales: sin costuras). */
  tri: Uint32Array;
  /** Región de cada vértice único (número del archivo) y el número de cada región por nombre. */
  region: Uint8Array;
  regionOf: Record<RegionName, number>;
  /** Vecinos de cada vértice único por las aristas. */
  adj: Neighbors;
  H: number;
  yMin: number;
  yMax: number;
  levels: MannequinLevels;
  female: boolean;
  /** Hombro (articulación) y dirección del brazo en la plantilla (ángulo con la vertical). */
  J: readonly [number, number, number];
  thetaT: number;
  tBiceps: number;
  tElbow: number;
  tWrist: number;
  /** A lo largo del brazo, de metros a la escala de referencia de los patrones (codo 0,3; muñeca 0,565). */
  armT: (t: number) => number;
  knotY: Float64Array;
  armKnotT: Float64Array;
  yDelt: number;
  /** Lado (-1, 0 en el plano de simetría, 1) y posición de plantilla con x en positivo. */
  SGN: Float32Array;
  X: Float32Array;
  Y: Float32Array;
  Z: Float32Array;
  /** Tramo de altura y pesos de interpolación entre nudos (los anchos). */
  SEG: Uint8Array;
  CW: Float32Array;
  /**
   * Mapa vertical por tramos (pie, pierna, tronco, cuello, cabeza): alturas de la plantilla donde cambia la escala
   * (piso, tobillo, entrepierna, horquilla del esternón, mentón, coronilla) y el tramo de cada vértice.
   */
  phiY: Float64Array;
  PSEG: Uint8Array;
  /** Avance (0 a 1) dentro del tramo vertical. */
  PU: Float32Array;
  /** 2 = cabeza (rígida, ni pasa por el tronco), 1 = con peso de cabeza, de cuello o de pie, 0 = nada de eso. */
  MIX: Uint8Array;
  /**
   * Peso "cabeza" (1 = se mueve rígida, con una sola escala) y peso "tubo del cuello" (escala solo con el cuello medido),
   * y el eje del tubo (z, m). Lo que sobra hasta 1 sigue al tronco.
   */
  WH: Float32Array;
  WN: Float32Array;
  /** Parte del cuello de más (o de menos) que lleva cada vértice del tubo: 1 hasta el anillo, más afuera baja (ρ0/ρ). */
  NR: Float32Array;
  neckZ: number;
  /** Brazo de palanca de la cintura escapular por vértice (m, ver buildTemplate) y la función que lo da para una x. */
  GL: Float32Array;
  girdleAt: (x: number) => number;
  girdleUp: (y: number) => number;
  /** Peso "pie" (1 = escala parejo con su largo, alrededor del tobillo) y el centro del tobillo (x, z; m). */
  WF: Float32Array;
  footX: number;
  footZ: number;
  /** Centro de escalado por vértice. */
  XC: Float32Array;
  ZC: Float32Array;
  /** Margen mínimo entre los muslos. */
  MCL: Float32Array;
  /** Perfil de una panza grande por vértice (ver bellF en buildTemplate): de frente sin y con caída, y de ancho. */
  BF0: Float32Array;
  BF1: Float32Array;
  BX: Float32Array;
  /** Cuánto manda ese perfil (se apaga hacia el bajo busto). */
  BW: Float32Array;
  bellF: (y: number, sag: number) => number;
  bellX: (y: number) => number;
  bellW: (y: number) => number;
  /** Peso "brazo": 1 = se mueve con el brazo, 0 = con el tronco. Y cuánto se mezcla por posición y no por giro. */
  WA: Float32Array;
  PM: Float32Array;
  /** Peso "deltoides" del brazo (ver buildTemplate). */
  DL: Float32Array;
  /** Coordenadas en el marco del brazo: a lo largo, hacia afuera, hacia adelante; y el eje del brazo a esa altura. */
  AT: Float32Array;
  A1: Float32Array;
  A2: Float32Array;
  AC1: Float32Array;
  AC2: Float32Array;
  ASEG: Uint8Array;
  AW: Float32Array;
  /** Normal de la plantilla (del lado de x >= 0). */
  N0: Float32Array;
  /** Relieve muscular: cuánto sobresale de la superficie alisada, la normal de esa superficie y cuánto pesa (0-1). */
  RL: Float32Array;
  NS: Float32Array;
  RW: Float32Array;
  /**
   * Fuerza fija del mapa de normales (0-1): baja en los pliegues hondos del tronco (debajo de los glúteos, la axila,
   * la ingle), donde el horneado deja vetas. Y cuánto la suaviza la grasa del cuerpo (0 en cara, manos y pies).
   */
  CR: Float32Array;
  DW: Float32Array;
  sT: number;
  cT: number;
  /** Medio ancho del cuerpo sin brazos por altura y casillero de fondo (z desde zLo, cada zStep). */
  hwz: Float32Array;
  zLo: number;
  zStep: number;
  /** Patrones de músculo y grasa por zona (ver mannequin-shape.ts) y lo que los patrones saben del cuerpo. */
  shape: ShapeData;
  shapeGeo: ShapeGeometry;
  rings: Record<RingKey, Ring>;
  /** Franja de hombros: vértices y triángulos que pueden cruzar la altura de los deltoides (para medir "espalda"). */
  bandV: Int32Array;
  bandT: Int32Array;
  /**
   * Cinta del pecho: vértices y triángulos del tronco (sin brazos) alrededor de su altura, y su largo en la plantilla
   * (m). Se mide como una cinta de verdad, apoyada en lo que sobresale: no se mete entre los pechos (ver chestCm).
   */
  chestV: Int32Array;
  chestT: Int32Array;
  chest0: number;
  /** Vértices y triángulos del brazo alrededor del bíceps: alcanza con esos para cortar el perímetro del brazo. */
  armBand: Int32Array;
  armBandT: Int32Array;
  jW: SplineWeights;
  jZc: number;
  xcAt: (y: number) => number;
  zcAt: (y: number) => number;
  armR: (t: number) => number;
  armC1: (t: number) => number;
  armC2: (t: number) => number;
  /** Puntos del brazo que no pueden atravesar el cuerpo (ver ArmProbe). */
  armProbes: readonly ArmProbe[];
  /** Cuánto corren en promedio, alrededor del bíceps, un nivel de músculo y uno de grasa del brazo (m). */
  armMeanShape: readonly [number, number];
  zones: Map<MannequinZoneKey, Float32Array>;
};

const HWN = 160;
const HWZ_N = 32;
// En qué fondos se prueba el corte del brazo contra el tronco: en el eje, ± medio radio y ± un radio.
const PROBE_Z = [-1, -0.5, 0, 0.5, 1] as const;
// Pasadas de Taubin para la superficie alisada del relieve (ver el paso 6 de buildTemplate).
const RELIEF_PASSES = 80;
const templates: Partial<Record<BodySex, MannequinTemplate>> = {};
const models: Partial<Record<BodySex, BodyModel>> = {};
const loading: Partial<Record<BodySex, Promise<MannequinTemplate>>> = {};
// Cualquier valor que no sea 'female' se trata como 'male', igual en todas las entradas (un sexo viejo o nulo en
// tiempo de ejecución no puede dejar a nadie esperando una plantilla que nunca llega).
const sexKey = (sex: BodySex): BodySex => (sex === 'female' ? 'female' : 'male');

/** true si la plantilla de ese sexo ya está armada: pedirla no bloquea. */
export const hasMannequinTemplate = (sex: BodySex): boolean => templates[sexKey(sex)] !== undefined;

/** Carga el modelo (.bin) de ese sexo desde bytes ya leídos (en Node, del disco); en el navegador lo baja loadMannequinTemplate. */
export function setMannequinModel(sex: BodySex, data: ArrayBuffer): void {
  models[sexKey(sex)] = parseBodyModel(data);
}

/** Plantilla del sexo pedido, con el modelo ya cargado. La primera vez la arma de un tirón; después sale de la caché. */
export function getMannequinTemplate(sex: BodySex): MannequinTemplate {
  const key = sexKey(sex);
  const cached = templates[key];
  if (cached) return cached;
  const model = models[key];
  if (!model) throw new Error(`maniquí: falta el modelo (${key}): cargalo con loadMannequinTemplate`);
  const steps = buildTemplate(key, model);
  for (;;) {
    const step = steps.next();
    if (step.done) return (templates[key] = step.value);
  }
}

/**
 * Baja el modelo de ese sexo (solo ese, y una sola vez) y arma la plantilla en tandas cortas: entre una y otra le
 * devuelve el hilo al navegador, así la pantalla sigue respondiendo a los toques. Sin workers: el CSP de las apps no
 * los contempla. Si la descarga falla, rechaza con MannequinLoadError (ver fetchMannequinModel): vale reintentar.
 */
export function loadMannequinTemplate(
  sex: BodySex,
  onProgress?: (fraction: number) => void,
): Promise<MannequinTemplate> {
  const key = sexKey(sex);
  const cached = templates[key];
  if (cached) return Promise.resolve(cached);
  // La descarga en curso (si una pantalla ya la pidió) también avisa a este pedido cuánto lleva.
  if (onProgress && !models[key]) void fetchMannequinModel(key, onProgress).catch(() => {});
  return (loading[key] ??= (async () => {
    const pause = makePause();
    try {
      if (!models[key]) {
        const model = await fetchMannequinModel(key, onProgress);
        await pause.next();
        models[key] ??= model;
      }
      const steps = buildTemplate(key, models[key]);
      let slice = performance.now();
      for (;;) {
        const step = steps.next();
        // Otro pedido pudo haberla armado de un tirón mientras tanto: gana la que ya está en la caché.
        if (step.done) return (templates[key] ??= step.value);
        // Tandas de unos 8 ms: el generador ofrece muchos puntos de corte y acá se suelta el hilo solo cuando hace falta.
        if (performance.now() - slice > TANDA_MS) {
          await pause.next();
          slice = performance.now();
        }
      }
    } finally {
      pause.close();
      delete loading[key]; // si falló, el próximo pedido vuelve a intentar
    }
  })());
}

const TANDA_MS = 8;

/**
 * Soltar el hilo entre tandas. Con un MessageChannel la vuelta es inmediata: setTimeout(0) espera al menos 4 ms después
 * de unas pocas llamadas seguidas. Igual es una tarea nueva: el navegador atiende toques y dibuja entre una y otra.
 */
function makePause(): { next: () => Promise<void>; close: () => void } {
  if (typeof MessageChannel === 'undefined') {
    return { next: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), close: () => {} };
  }
  // core no tipa el DOM y los tipos de Node no declaran onmessage, que el navegador y Node sí tienen en tiempo de ejecución.
  type Port = { onmessage: (() => void) | null; postMessage(message: unknown): void; close(): void };
  const channel = new MessageChannel() as unknown as { port1: Port; port2: Port };
  let wake: (() => void) | null = null;
  channel.port1.onmessage = () => {
    const resolve = wake;
    wake = null;
    resolve?.();
  };
  return {
    next: () =>
      new Promise<void>((resolve) => {
        wake = resolve;
        channel.port2.postMessage(0);
      }),
    close: () => {
      channel.port1.close();
      channel.port2.close();
    },
  };
}

/** Tabla de una función de y (o de t) cada `step` metros desde `lo`, con lectura interpolada y acotada a las puntas. */
type Lut = { lo: number; step: number; v: Float64Array };
const lutAt = ({ lo, step, v }: Lut, s: number) => {
  const p = clamp((s - lo) / step, 0, v.length - 1);
  const i = Math.min(v.length - 2, p | 0);
  return v[i]! + (v[i + 1]! - v[i]!) * (p - i);
};
/**
 * Tabla por promedio de muestras (s, valor), con los casilleros vacíos rellenados con el vecino lleno más cercano y
 * suavizada con una campana de ancho `sigma` (m): un centro o un radio que salta de un casillero a otro arruga la piel.
 */
function lutFrom(lo: number, hi: number, step: number, samples: ArrayLike<number>, sigma: number, fallback = 0): Lut {
  const n = Math.max(2, Math.ceil((hi - lo) / step) + 1);
  const sum = new Float64Array(n);
  const cnt = new Float64Array(n);
  for (let i = 0; i < samples.length; i += 2) {
    const b = Math.round((samples[i]! - lo) / step);
    if (b < 0 || b >= n) continue;
    sum[b] = sum[b]! + samples[i + 1]!;
    cnt[b] = cnt[b]! + 1;
  }
  const raw = new Float64Array(n);
  let last = -1;
  for (let b = 0; b < n; b++) {
    if (cnt[b]) {
      raw[b] = sum[b]! / cnt[b]!;
      // Rellena hacia atrás el tramo vacío desde el último lleno (o desde el principio).
      for (let k = last + 1; k < b; k++) raw[k] = last < 0 ? raw[b]! : k - last <= b - k ? raw[last]! : raw[b]!;
      last = b;
    }
  }
  for (let k = last + 1; k < n; k++) raw[k] = last < 0 ? fallback : raw[last]!;
  const r = Math.max(1, Math.round((3 * sigma) / step));
  const v = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    let s = 0;
    let w = 0;
    for (let k = -r; k <= r; k++) {
      const g = Math.exp(-0.5 * ((k * step) / sigma) ** 2);
      s += g * raw[clamp(b + k, 0, n - 1)]!;
      w += g;
    }
    v[b] = s / w;
  }
  return { lo, step, v };
}

/** De a pares (x, y), creciente en x: interpolación lineal por tramos, y recta con la pendiente de la punta afuera. */
const piecewise = (pts: readonly (readonly [number, number])[]) => (x: number) => {
  let i = 0;
  while (i < pts.length - 2 && x > pts[i + 1]![0]) i++;
  const [x0, y0] = pts[i]!;
  const [x1, y1] = pts[i + 1]!;
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};

// Generador: cada `yield` es un punto donde loadMannequinTemplate puede soltar el hilo.
function* buildTemplate(sex: BodySex, M: BodyModel): Generator<void, MannequinTemplate> {
  const t0 = performance.now();
  const female = sex === 'female';
  const { nv, nu, dup, pos: P0 } = M;
  const checks: string[] = [];
  const regionOf = {} as Record<RegionName, number>;
  for (const name of REGION_NAMES) {
    const r = M.regions.indexOf(name);
    if (r < 0) throw new Error(`maniquí: al modelo le falta la región ${name}`);
    regionOf[name] = r;
  }
  for (const name of BONE_NAMES) if (!M.bones[name]) throw new Error(`maniquí: al modelo le falta el hueso ${name}`);
  const R = (name: RegionName) => regionOf[name]!;
  const bone = (name: (typeof BONE_NAMES)[number]) => M.bones[name]!;
  const region = M.region;
  const isIn = (v: number, ...names: RegionName[]) => names.some((n) => region[v] === R(n));
  const ARM = new Set([R('upper_arm_l'), R('upper_arm_r'), R('forearm_l'), R('forearm_r'), R('hand_l'), R('hand_r')]);
  const LEG = new Set([R('thigh_l'), R('thigh_r'), R('calf_l'), R('calf_r'), R('foot_l'), R('foot_r')]);
  const isArm = (v: number) => ARM.has(region[v]!);
  const isLeg = (v: number) => LEG.has(region[v]!);

  // Triángulos sobre los vértices únicos: así las costuras de UV no cortan los anillos ni las normales.
  const tri = new Uint32Array(M.index.length);
  for (let i = 0; i < tri.length; i++) {
    const v = M.index[i]!;
    tri[i] = v < nu ? v : dup[v - nu]!;
  }
  const yMin = 0;
  const H = M.height;
  const yMax = H;
  const SGN = new Float32Array(nu);
  const X = new Float32Array(nu);
  const Y = new Float32Array(nu);
  const Z = new Float32Array(nu);
  for (let v = 0; v < nu; v++) {
    const x = P0[3 * v]!;
    SGN[v] = x > 0 ? 1 : x < 0 ? -1 : 0;
    X[v] = Math.abs(x);
    Y[v] = P0[3 * v + 1]!;
    Z[v] = P0[3 * v + 2]!;
  }
  yield;
  const adj = neighbors(tri, nu);
  yield;
  const N0 = new Float32Array(nu * 3);
  vertexNormals(P0, tri, nu, N0);
  for (let v = 0; v < nu; v++) N0[3 * v] = N0[3 * v]! * SGN[v]!; // del lado de x >= 0, como X
  yield;

  // 1) Marco del brazo (del lado izquierdo, +X): eje del hombro a la muñeca, y el eje real (los huesos) a lo largo.
  const ua = bone('upper_arm_l');
  const fa = bone('forearm_l');
  const hb = bone('hand_l');
  const J = [ua[0]!, ua[1]!, ua[2]!] as const;
  const thetaT = Math.atan2(hb[0]! - J[0], J[1] - hb[1]!);
  const sT = Math.sin(thetaT);
  const cT = Math.cos(thetaT);
  const toArm = (x: number, y: number, z: number) => {
    const qx = x - J[0];
    const qy = y - J[1];
    return [qx * sT - qy * cT, qx * cT + qy * sT, z - J[2]] as const;
  };
  const elbow = toArm(fa[0]!, fa[1]!, fa[2]!);
  const wrist = toArm(hb[0]!, hb[1]!, hb[2]!);
  const handEnd = toArm(hb[3]!, hb[4]!, hb[5]!);
  const tElbow = elbow[0];
  const tWrist = wrist[0];
  const tBiceps = 0.52 * tElbow;
  const armT = piecewise([
    [0, 0],
    [tElbow, 0.3],
    [tWrist, 0.565],
  ]);
  // Eje del brazo a lo largo: los huesos, suavizados (con el quiebre del codo tal cual, escalar alrededor del eje
  // dejaba un pliegue en el codo).
  const axisPts: number[] = [];
  const axis1: number[] = [];
  const axis2: number[] = [];
  for (let t = -0.2; t <= handEnd[0] + 0.15; t += 0.004) {
    const a: readonly number[] = t < tElbow ? [0, 0, 0] : t < tWrist ? elbow : wrist;
    const b: readonly number[] = t < tElbow ? elbow : t < tWrist ? wrist : handEnd;
    const u = clamp((t - a[0]!) / (b[0]! - a[0]!), t < 0 ? -1 : 0, 2);
    axisPts.push(t);
    axis1.push(t, a[1]! + (b[1]! - a[1]!) * u);
    axis2.push(t, a[2]! + (b[2]! - a[2]!) * u);
  }
  const armLo = -0.2;
  const armHi = handEnd[0] + 0.15;
  const C1 = lutFrom(armLo, armHi, 0.004, axis1, 0.03);
  const C2 = lutFrom(armLo, armHi, 0.004, axis2, 0.03);
  const armC1 = (t: number) => lutAt(C1, t);
  const armC2 = (t: number) => lutAt(C2, t);
  const AT = new Float32Array(nu);
  const A1 = new Float32Array(nu);
  const A2 = new Float32Array(nu);
  const AC1 = new Float32Array(nu);
  const AC2 = new Float32Array(nu);
  for (let v = 0; v < nu; v++) {
    const [t, l, h] = toArm(X[v]!, Y[v]!, Z[v]!);
    AT[v] = t;
    A1[v] = l;
    A2[v] = h;
    AC1[v] = armC1(t);
    AC2[v] = armC2(t);
  }
  yield;

  // 2) Alturas de referencia.
  const yKnee = bone('thigh_l')[4]!;
  const yAnkle = bone('shin_l')[4]!;
  let yCrotch = Infinity;
  let yUnder = -Infinity;
  let headBottom = Infinity;
  let neckBottom = Infinity;
  for (let v = 0; v < nu; v++) {
    const y = Y[v]!;
    if (region[v] === R('pelvis') && X[v]! < 0.02) yCrotch = Math.min(yCrotch, y);
    else if (region[v] === R('abdomen')) yUnder = Math.max(yUnder, y);
    else if (region[v] === R('head')) headBottom = Math.min(headBottom, y);
    else if (region[v] === R('neck')) neckBottom = Math.min(neckBottom, y);
  }
  // Axila: el punto más bajo del borde entre el brazo y el pecho.
  let yArmpit = Infinity;
  let tArmpit = Infinity;
  const up = new Set([R('upper_arm_l'), R('upper_arm_r')]);
  for (let i = 0; i < tri.length; i += 3) {
    let arm = -1;
    let chest = false;
    for (let k = 0; k < 3; k++) {
      const v = tri[i + k]!;
      if (up.has(region[v]!)) arm = v;
      else if (region[v] === R('chest')) chest = true;
    }
    if (arm >= 0 && chest && Y[arm]! < yArmpit) {
      yArmpit = Y[arm]!;
      tArmpit = AT[arm]!;
    }
  }
  // Punta del busto (o del pectoral): lo más adelante del pecho, entre el bajo busto y la axila.
  let bust = [0.08, (yUnder + yArmpit) / 2] as [number, number];
  let bestZ = -Infinity;
  for (let v = 0; v < nu; v++) {
    const x = X[v]!;
    const y = Y[v]!;
    if (region[v] === R('chest') && x > 0.03 && x < 0.16 && y > yUnder && y < yArmpit + 0.03 && Z[v]! > bestZ) {
      bestZ = Z[v]!;
      bust = [x, y];
    }
  }
  // Glúteo: su punto más saliente hacia atrás.
  let glute = [0.08, yCrotch + 0.1] as [number, number];
  let backZ = Infinity;
  for (let v = 0; v < nu; v++) {
    if (isIn(v, 'glute_l', 'glute_r') && Z[v]! < backZ) {
      backZ = Z[v]!;
      glute = [X[v]!, Y[v]!];
    }
  }
  // La cinta del pecho va a la altura de las tetillas; si ahí el brazo ya está pegado al tronco (en el hombre la axila
  // queda a la altura de las tetillas), un poco debajo de la axila: con el brazo en el corte el contorno no sería del pecho.
  const yChest = Math.min(bust[1], yArmpit - 0.012);
  // Ombligo: el hoyo más hondo del perfil del frente en el abdomen (más abajo aparecen el pubis y los genitales).
  const yWaist = findNavel(X, Y, Z, isArm, mix(yCrotch, yUnder, 0.45), yUnder - 0.02) ?? mix(yCrotch, yUnder, 0.69);
  yield;

  // 3) Peso "brazo". Las regiones del brazo valen 1 y el resto 0, difundido por la malla: así el hombro (el deltoides
  // es del brazo) se dobla de a poco. Corrido hacia el brazo: el costado del pecho queda 100 % tronco. Debajo de la
  // axila el brazo ya está separado del tronco: ahí es todo brazo (el anillo del bíceps tiene que serlo).
  const WA = new Float32Array(nu);
  {
    let a = new Float32Array(nu);
    let b = new Float32Array(nu);
    for (let v = 0; v < nu; v++) a[v] = isArm(v) ? 1 : 0;
    for (let i = 0; i < 20; i++) {
      diffuse(adj, a, b, 0.5);
      [a, b] = [b, a];
      if ((i & 3) === 3) yield;
    }
    for (let v = 0; v < nu; v++) {
      WA[v] = isArm(v) ? Math.max(smoothstep(0.5, 0.95, a[v]!), smoothstep(tArmpit - 0.01, tArmpit + 0.02, AT[v]!)) : 0;
    }
  }

  // Debajo de la axila el brazo ya se separó del tronco: en el pliegue de atrás, girar mezclado (cada punto un poco)
  // arrastraba la piel del brazo contra la de la espalda y daba vuelta triángulos al abrir el brazo; ahí se mezclan las
  // posiciones (el tronco quieto, el brazo girado entero).
  const PM = new Float32Array(nu);
  for (let v = 0; v < nu; v++) PM[v] = WA[v]! > 0 && WA[v]! < 1 ? smoothstep(J[1] - 0.03, J[1] - 0.08, Y[v]!) : 0;
  // El deltoides (del hombro hasta poco antes del bíceps): lo que la espalda engorda o afina del brazo. Termina antes
  // del anillo del bíceps, así el brazo y la espalda se calibran sin pisarse.
  const DL = new Float32Array(nu);
  // En la punta del hombro, menos: un deltoides que se achica entero dejaba un escalón arriba del brazo.
  for (let v = 0; v < nu; v++) {
    DL[v] = WA[v]! > 0 ? smoothstep(tBiceps - 0.015, 0.03, AT[v]!) * (0.4 + 0.6 * smoothstep(-0.06, 0.02, AT[v]!)) : 0;
  }

  // 4) Centros de cada corte: del tronco (con cuello y cabeza) y de cada pierna, por altura.
  const torsoS: number[] = [];
  const legX: number[] = [];
  const legZ: number[] = [];
  {
    // Mitad entre el punto de más adelante y el de más atrás de cada franja de 4 mm (el centro de la caja del corte).
    const BIN = 0.004;
    const nb = Math.ceil(H / BIN) + 1;
    const tz = new Float64Array(nb * 2).fill(NaN);
    const lx = new Float64Array(nb * 2).fill(NaN);
    const lz = new Float64Array(nb * 2).fill(NaN);
    const widen = (arr: Float64Array, b: number, val: number) => {
      if (!(arr[2 * b]! <= val)) arr[2 * b] = Number.isNaN(arr[2 * b]!) ? val : Math.min(arr[2 * b]!, val);
      if (!(arr[2 * b + 1]! >= val))
        arr[2 * b + 1] = Number.isNaN(arr[2 * b + 1]!) ? val : Math.max(arr[2 * b + 1]!, val);
    };
    for (let v = 0; v < nu; v++) {
      const b = Math.round(Y[v]! / BIN);
      if (isLeg(v)) {
        if (SGN[v]! > 0) {
          widen(lx, b, X[v]!);
          widen(lz, b, Z[v]!);
        }
      } else if (WA[v] === 0) widen(tz, b, Z[v]!);
    }
    for (let b = 0; b < nb; b++) {
      if (!Number.isNaN(tz[2 * b]!)) torsoS.push(b * BIN, 0.5 * (tz[2 * b]! + tz[2 * b + 1]!));
      if (!Number.isNaN(lx[2 * b]!)) {
        legX.push(b * BIN, 0.5 * (lx[2 * b]! + lx[2 * b + 1]!));
        legZ.push(b * BIN, 0.5 * (lz[2 * b]! + lz[2 * b + 1]!));
      }
    }
  }
  // El centro del tronco, bien suavizado: si sigue la cintura hundida y los glúteos, el frente queda más lejos del
  // centro a la altura de los glúteos, escala más, y una panza grande salía en dos bultos.
  const TC = lutFrom(0, H, 0.004, torsoS, 0.08);
  const LX = lutFrom(0, H, 0.004, legX, 0.02, 0.09);
  const LZ = lutFrom(0, H, 0.004, legZ, 0.02);
  const torsoCz = (y: number) => lutAt(TC, y);
  const legCx = (y: number) => lutAt(LX, Math.min(y, yCrotch));
  const legCz = (y: number) => lutAt(LZ, Math.min(y, yCrotch));
  yield;

  // Cuello: la cinta va a mitad del cuello, que en un corte horizontal es donde el cuello es más fino (la cinta real va
  // inclinada: baja adelante y sube atrás). Más abajo el corte horizontal ya agarra el trapecio por atrás, el anillo
  // mide de más y un cuello de 38 cm quedaba finito, como de alambre.
  let yNeck = mix(neckBottom, headBottom, 0.5);
  {
    let best = Infinity;
    for (let k = 0; k <= 8; k++) {
      const y = mix(neckBottom + 0.012, headBottom - 0.008, k / 8);
      const lp = pickLoop(P0, sliceLoops(P0, tri, null, 0, y, 0, 0, 1, 0), 0, y, torsoCz(y));
      const len = lp ? loopLength(P0, lp) : Infinity;
      if (len < best) {
        best = len;
        yNeck = y;
      }
      yield;
    }
  }
  const yJaw = headBottom + 0.3 * (H - headBottom);
  // Horquilla del esternón: donde termina el cuello por delante (de ahí al mentón es el largo del cuello de ANSUR).
  let yJugular = Infinity;
  for (let v = 0; v < nu; v++) {
    if (region[v] === R('neck') && X[v]! < 0.01 && Z[v]! > torsoCz(Y[v]!)) yJugular = Math.min(yJugular, Y[v]!);
  }
  const Jy = J[1];
  const levels: MannequinLevels = {
    ankle: yAnkle,
    calf: yKnee - 0.33 * (yKnee - yAnkle),
    knee: yKnee,
    thigh: yKnee + 0.61 * (yCrotch - yKnee),
    crotch: yCrotch,
    hip: yCrotch + 0.32 * (yWaist - yCrotch),
    lowBelly: yCrotch + 0.62 * (yWaist - yCrotch),
    waist: yWaist,
    underbust: yUnder,
    chest: yChest,
    // Nudo de interpolación entre el pecho y el hombro (la axila real puede quedar pegada a la cinta del pecho).
    armpit: yChest + 0.55 * (Jy - yChest),
    shoulder: Jy,
    shoulderTop: Jy + 0.29 * (yNeck - Jy),
    trap: Jy + 0.71 * (yNeck - Jy),
    neck: yNeck,
    neckTop: yNeck + 0.3 * (yJaw - yNeck),
    jaw: yJaw,
    headBottom,
    jugular: yJugular,
  };
  const knotY = Float64Array.of(
    yMin,
    levels.ankle,
    levels.calf,
    levels.knee,
    levels.thigh,
    levels.crotch,
    levels.hip,
    levels.lowBelly,
    levels.waist,
    levels.underbust,
    levels.chest,
    levels.armpit,
    levels.shoulder,
    levels.shoulderTop,
    levels.trap,
    levels.neck,
    levels.neckTop,
    levels.jaw,
    yMax,
  );
  for (let k = 1; k < knotY.length; k++) {
    if (!(knotY[k]! - knotY[k - 1]! > 0.008))
      checks.push(`nudos de altura fuera de orden en ${k}: ${knotY.join(', ')}`);
  }
  const phiY = Float64Array.of(yMin, yAnkle, yCrotch, yJugular, headBottom, yMax);
  for (let k = 1; k < phiY.length; k++) {
    if (!(phiY[k]! - phiY[k - 1]! > 0.02)) checks.push(`tramos de altura fuera de orden en ${k}: ${phiY.join(', ')}`);
  }
  // Fracción de referencia (ver mannequin-shape.ts): la altura llevada por tramos a la de un cuerpo de referencia.
  const F = piecewise([
    [0, 0],
    [yAnkle, 0.045],
    [yKnee, 0.285],
    [yCrotch, 0.472],
    [yWaist, 0.605],
    [yUnder, 0.665],
    [bust[1], 0.725],
    [Jy, 0.79],
    [yNeck, 0.853],
    [H, 1],
  ]);
  // Perfil de una panza grande (0 a 1 de lo que sobresale, por altura): redondo, con lo más saliente en el ombligo (o
  // más abajo con mucha panza, `sag`), y cayendo en curva hacia el bajo busto y hacia el pubis. Con los nudos solos, el
  // frente iba en línea recta del pecho a la punta de la panza (una carpa). bellX es lo mismo para el ancho.
  const yTh = levels.thigh;
  const bellF = (y: number, sag: number) => {
    const ya = mix(yWaist, levels.lowBelly, 0.6 * sag);
    if (y >= ya) {
      if (y >= yUnder) return 0.3 * (1 - smoothstep(yUnder, yChest, y));
      return 1 - 0.7 * ((y - ya) / (yUnder - ya)) ** 4;
    }
    if (y <= yCrotch) return 0.2 * (1 - smoothstep(yCrotch, yTh, y));
    return 1 - 0.8 * ((ya - y) / (ya - yCrotch)) ** 2.5;
  };
  // Cerca del bajo busto manda la curva de nudos: el pliegue y el busto quedan como estaban.
  const bellW = (y: number) => 1 - smoothstep(mix(yWaist, yUnder, 0.5), yUnder, y);
  const bellX = (y: number) => {
    if (y >= yWaist) {
      if (y >= yUnder) return 0.5 * (1 - smoothstep(yUnder, yChest, y));
      return 1 - 0.5 * ((y - yWaist) / (yUnder - yWaist)) ** 2.5;
    }
    if (y <= levels.hip) return 0.3 * (1 - smoothstep(levels.hip, yCrotch, y));
    return 1 - 0.7 * ((yWaist - y) / (yWaist - levels.hip)) ** 2;
  };
  // Arranque del brazo en el marco del brazo (m): de -0,1 (deltoides) a la mano, en la proporción del cuerpo de referencia.
  const armKnotT = Float64Array.of(
    -0.1,
    0.1 * tElbow,
    tBiceps,
    tElbow,
    tElbow + 0.27 * (tWrist - tElbow),
    tWrist,
    Math.max(handEnd[0], tWrist + 0.1),
  );

  // 5) Por vértice: tramo de altura, centro de escalado y tramo del brazo.
  // Cada muslo escala alrededor de su propio eje hasta cerca de la entrepierna, y recién ahí pasa al centro del cuerpo:
  // con la mudanza repartida desde la rodilla, en un cuerpo pesado el costado del muslo escalaba desde casi el medio
  // del cuerpo y quedaba en globo, más ancho que la cadera.
  const xcAt = (y: number) => legCx(y) * (1 - smoothstep(yCrotch - 0.14, yCrotch + 0.01, y));
  const zcAt = (y: number) => mix(legCz(y), torsoCz(y), smoothstep(yCrotch - 0.03, yCrotch + 0.03, y));
  const SEG = new Uint8Array(nu);
  const CW = new Float32Array(nu * 4);
  const PSEG = new Uint8Array(nu);
  const PU = new Float32Array(nu);
  const XC = new Float32Array(nu);
  const ZC = new Float32Array(nu);
  const MCL = new Float32Array(nu);
  const BF0 = new Float32Array(nu);
  const BF1 = new Float32Array(nu);
  const BX = new Float32Array(nu);
  const BW = new Float32Array(nu);
  const ASEG = new Uint8Array(nu);
  const AW = new Float32Array(nu * 4);
  const hw = new Float32Array(HWN);
  // Lo mismo por casillero de fondo (z): el brazo cuelga a un costado, y una panza o un pecho que crecen hacia adelante
  // solo lo tocan si llegan a su z (ver armAngle).
  let zLo = Infinity;
  let zHi = -Infinity;
  for (let v = 0; v < nu; v++) {
    if (WA[v]! < 0.3) {
      zLo = Math.min(zLo, Z[v]!);
      zHi = Math.max(zHi, Z[v]!);
    }
  }
  const zStep = (zHi - zLo) / (HWZ_N - 1);
  const hwz = new Float32Array(HWN * HWZ_N);
  for (let v = 0; v < nu; v++) {
    const y = Y[v]!;
    const w = splineWeights(knotY, y);
    SEG[v] = w[0];
    CW.set([w[1], w[2], w[3], w[4]], 4 * v);
    let p = 0;
    while (p < phiY.length - 2 && y > phiY[p + 1]!) p++;
    PSEG[v] = p;
    PU[v] = (y - phiY[p]!) / (phiY[p + 1]! - phiY[p]!);
    XC[v] = xcAt(y);
    ZC[v] = zcAt(y);
    // Entre los muslos: margen mínimo para que no se crucen al engordar.
    MCL[v] = WA[v] === 0 ? INNER_GAP * smoothstep(yCrotch, yCrotch - 0.04, y) : 0;
    BF0[v] = bellF(y, 0);
    BF1[v] = bellF(y, 1);
    BX[v] = bellX(y);
    BW[v] = bellW(y);
    const aw = splineWeights(armKnotT, AT[v]!);
    ASEG[v] = aw[0];
    AW.set([aw[1], aw[2], aw[3], aw[4]], 4 * v);
    if (WA[v]! < 0.3) {
      const b = clamp(Math.round(((y - yMin) / (yMax - yMin)) * (HWN - 1)), 0, HWN - 1);
      if (X[v]! > hw[b]!) hw[b] = X[v]!;
      const i = b * HWZ_N + Math.round((Z[v]! - zLo) / zStep);
      if (X[v]! > hwz[i]!) hwz[i] = X[v]!;
    }
    if ((v & 4095) === 4095) yield;
  }
  for (let b = 1; b < HWN; b++) if (hw[b] === 0) hw[b] = hw[b - 1]!;
  {
    // Un casillero de margen hacia cada lado, en z y en altura: la malla no tiene un vértice en cada casillero (los
    // anillos del muslo van cada 1 a 2 cm), y un casillero sin el borde de afuera dejaba pasar la mano.
    const raw = hwz.slice();
    for (let b = 0; b < HWN; b++) {
      for (let k = 0; k < HWZ_N; k++) {
        let m = 0;
        for (let db = -1; db <= 1; db++) {
          for (let dk = -1; dk <= 1; dk++) {
            const bb = b + db;
            const kk = k + dk;
            if (bb >= 0 && bb < HWN && kk >= 0 && kk < HWZ_N) m = Math.max(m, raw[bb * HWZ_N + kk]!);
          }
        }
        hwz[b * HWZ_N + k] = m;
      }
    }
  }

  // 6) Relieve muscular: lo que la piel sobresale de una versión alisada de sí misma (Taubin: alisa sin achicar).
  // Solo en el tronco y las piernas, y se apaga de a poco hacia el cuello, los brazos y los pies.
  const RL = new Float32Array(nu);
  const NS = new Float32Array(nu * 3);
  const RW = new Float32Array(nu);
  {
    const fixed = new Uint8Array(nu);
    for (let v = 0; v < nu; v++) {
      fixed[v] = isIn(v, 'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r') ? 1 : 0;
    }
    // Bien alisada: en un cuerpo con mucha panza el frente escala 2 o 3 veces, y lo que quedara en la superficie que
    // se escala (ombligo, abdominales, la pancita baja del escaneo) se agrandaba igual y dejaba la panza en bultos
    // escalonados. Al deformar se escala la superficie alisada y el relieve se suma después, sin agrandarlo (ver apply).
    // Solo se mueven el tronco, los brazos y las piernas (unos 14 mil vértices): la cabeza, las manos y los pies quedan.
    const a = Float32Array.from(P0);
    const b = new Float32Array(nu * 3);
    for (let i = 0; i < RELIEF_PASSES; i++) {
      smoothStep3(adj, a, b, 0.5, fixed);
      smoothStep3(adj, b, a, -0.53, fixed);
      yield;
    }
    vertexNormals(a, tri, nu, b);
    const inRelief = (v: number) =>
      WA[v] === 0 &&
      isIn(v, 'chest', 'abdomen', 'pelvis', 'glute_l', 'glute_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r');
    let w0 = new Float32Array(nu);
    let w1 = new Float32Array(nu);
    for (let v = 0; v < nu; v++) w0[v] = inRelief(v) ? 1 : 0;
    for (let i = 0; i < 6; i++) {
      diffuse(adj, w0, w1, 0.5);
      [w0, w1] = [w1, w0];
    }
    for (let v = 0; v < nu; v++) {
      const g = 3 * v;
      const s = SGN[v]!;
      NS[g] = b[g]! * s;
      NS[g + 1] = b[g + 1]!;
      NS[g + 2] = b[g + 2]!;
      if (!inRelief(v)) continue;
      // El busto y los glúteos son volumen, no relieve: alisados, la grasa los achataba.
      const dz = Z[v]! - torsoCz(Y[v]!);
      const keep =
        (female
          ? smoothstep(-0.02, 0.03, dz) * Math.exp(-((X[v]! - bust[0]) ** 2 + (Y[v]! - bust[1]) ** 2) / 0.0045)
          : 0) +
        smoothstep(-0.02, 0.03, -dz) * Math.exp(-((X[v]! - glute[0]) ** 2 + (Y[v]! - glute[1]) ** 2) / 0.006);
      RW[v] = smoothstep(0.5, 1, w0[v]!) * (1 - Math.min(1, keep));
      const d = (P0[g]! - a[g]!) * b[g]! + (P0[g + 1]! - a[g + 1]!) * b[g + 1]! + (P0[g + 2]! - a[g + 2]!) * b[g + 2]!;
      RL[v] = RW[v]! * d;
    }
  }
  yield;

  // 7) Radio del brazo a lo largo (para que no atraviese el tronco al engordar): distancia media al eje.
  const radS: number[] = [];
  for (let v = 0; v < nu; v++) {
    if (WA[v]! > 0.5) radS.push(AT[v]!, Math.hypot(A1[v]! - AC1[v]!, A2[v]! - AC2[v]!));
  }
  const RAD = lutFrom(armLo, armHi, 0.004, radS, 0.015, 0.035);
  const armR = (t: number) => lutAt(RAD, t);

  // 8) Anillos de medición sobre la plantilla (el mismo anillo de aristas se sigue después de deformar).
  const ring = (name: string, lp: Loop | null): Ring => {
    if (!lp) throw new Error(`maniquí: no se pudo cortar el anillo ${name}`);
    return { ...lp, verts: Int32Array.from(new Set([...lp.a, ...lp.b])), len0: loopLength(P0, lp) };
  };
  const hRing = (name: string, y: number, cx: number, cz: number) =>
    ring(name, pickLoop(P0, sliceLoops(P0, tri, null, 0, y, 0, 0, 1, 0), cx, y, cz));
  // Centro del bíceps y el plano perpendicular al eje del brazo que pasa por ahí.
  const bc1 = armC1(tBiceps);
  const bx = J[0] + tBiceps * sT + bc1 * cT;
  const by = J[1] - tBiceps * cT + bc1 * sT;
  const bz = J[2] + armC2(tBiceps);
  // Cada corte recorre todos los triángulos: se suelta el hilo entre uno y otro.
  const neck = hRing('neck', yNeck, 0, torsoCz(yNeck));
  yield;
  const chest = hRing('chest', yChest, 0, torsoCz(yChest));
  yield;
  const waist = hRing('waist', yWaist, 0, torsoCz(yWaist));
  yield;
  const hip = hRing('hip', levels.hip, 0, torsoCz(levels.hip));
  yield;
  const thigh = hRing('thigh', levels.thigh, legCx(levels.thigh), legCz(levels.thigh));
  yield;
  const calf = hRing('calf', levels.calf, legCx(levels.calf), legCz(levels.calf));
  yield;
  const arm = ring('arm', pickLoop(P0, sliceLoops(P0, tri, null, bx, by, bz, sT, -cT, 0), bx, by, bz));
  yield;
  const rings: Record<RingKey, Ring> = { neck, chest, waist, hip, thigh, calf, arm };

  // 8b) Cabeza rígida y tubo del cuello (ver apply). wH vale 1 en toda la cabeza y baja por el cuello hasta 0 a 3,5 cm
  // de ella (con 2,5, un cuello fino para la cabeza dejaba pliegues debajo de la mandíbula): con una bajada más corta, un cuello fino o grueso (o una cabeza chica en una persona baja) dejaba un pliegue
  // debajo de la mandíbula. Adelante el anillo de medición queda a 8 mm del mentón, así que ahí el anillo ya es en parte
  // cabeza: sigue sin depender del tronco (el calibrador del cuello no ve ni el pecho ni la espalda).
  // wN es el tubo: lo que no es cabeza en el cuello; se apaga hacia abajo entre el hombro y su parte de arriba, y hacia
  // afuera antes del acromion, así el cuello no mueve los hombros.
  const WH = new Float32Array(nu);
  const WN = new Float32Array(nu);
  const NR = new Float32Array(nu);
  const neckZ = torsoCz(yNeck);
  // Medio ancho del anillo del cuello y su fondo (m).
  let ax = 0;
  let az = 0;
  for (const v of neck.verts) {
    ax = Math.max(ax, X[v]!);
    az = Math.max(az, Math.abs(Z[v]! - neckZ));
  }
  {
    // Por la distancia a la cabeza (en el espacio, no por la malla: en la nuca y debajo del mentón la piel del cuello
    // pasa cerca de la cabeza en pocas aristas, y una bajada por la malla quedaba cortada en un par de triángulos).
    const a = new Float32Array(nu);
    const low: number[] = [];
    for (let v = 0; v < nu; v++) {
      if (isIn(v, 'head') && Y[v]! < headBottom + 0.1) low.push(v);
      a[v] = isIn(v, 'head') ? 1 : 0;
    }
    let n = 0;
    // Distancia a la cabeza (0 en ella; lejos, 1 m).
    const dist = new Float32Array(nu).fill(1);
    for (let v = 0; v < nu; v++) {
      if (isIn(v, 'head')) dist[v] = 0;
      if (!isIn(v, 'neck')) continue;
      let d2 = Infinity;
      for (const h of low) d2 = Math.min(d2, (X[v]! - X[h]!) ** 2 + (Y[v]! - Y[h]!) ** 2 + (Z[v]! - Z[h]!) ** 2);
      dist[v] = Math.sqrt(d2);
      if ((++n & 255) === 255) yield;
    }
    // Arriba del anillo, la distancia se alisa por la malla (la cabeza queda en 0 y el anillo y lo de abajo, como
    // están): al costado, entre la mandíbula y el anillo, la distancia a la cabeza cambia de vecino de golpe, y con un
    // cuello fino para la cabeza (alto y flaco) quedaban pliegues en diagonal debajo de la mandíbula.
    const free: number[] = [];
    for (let v = 0; v < nu; v++) if (isIn(v, 'neck') && Y[v]! > yNeck + 0.002) free.push(v);
    // Promedio pesado por la inversa del largo de cada arista: en la nuca hay aristas largas que llegan a la cabeza, y
    // con el promedio parejo la línea del medio quedaba adelantada (un pliegue a lo largo de la nuca).
    const edgeW = (v: number, u: number) => 1 / Math.max(1e-4, Math.hypot(X[v]! - X[u]!, Y[v]! - Y[u]!, Z[v]! - Z[u]!));
    for (let i = 0; i < 40; i++) {
      for (const v of free) {
        let sum = 0;
        let wsum = 0;
        for (let j = adj.start[v]!; j < adj.start[v + 1]!; j++) {
          const u = adj.nbr[j]!;
          const w = edgeW(v, u);
          sum += w * dist[u]!;
          wsum += w;
        }
        dist[v] = sum / wsum;
      }
    }
    for (let v = 0; v < nu; v++) if (isIn(v, 'neck')) a[v] = smoothstep(0.035, 0, dist[v]!);
    // Distancia al eje del tubo en "anillos del cuello" (el anillo no es una elipse: su punto más lejano marca el 1).
    const rho = (v: number) => Math.hypot(X[v]! / ax, (Z[v]! - neckZ) / az);
    let rho0 = 0;
    for (const v of neck.verts) rho0 = Math.max(rho0, rho(v));
    // A dos tercios del camino al acromion: con un tercio, un cuello mucho más ancho o más fino que los hombros (espalda
    // chica) daba vuelta triángulos en la base del cuello (250 con espalda 105 y pecho 100).
    const rho1 = rho0 + ((J[0] / ax - rho0) * 2) / 3;
    for (let v = 0; v < nu; v++) {
      WH[v] = a[v]!;
      if (WA[v] === 0) {
        WN[v] =
          (1 - smoothstep(rho0, rho1, rho(v))) * smoothstep(levels.shoulder, levels.shoulderTop, Y[v]!) * (1 - WH[v]!);
        NR[v] = Math.min(1, rho0 / rho(v));
      }
    }
  }
  // El anillo es todo tubo y cabeza (nada de tronco), y sobre todo tubo: si no, el calibrador del cuello mide la cabeza.
  // Adelante queda a 8 mm del mentón y es casi todo cabeza; con la bajada de 3,5 cm el promedio es 0,80.
  const ringTube = neck.verts.reduce((s, v) => s + WN[v]!, 0) / neck.verts.length;
  if (!neck.verts.every((v) => WN[v]! + WH[v]! >= 0.999) || !(ringTube > 0.75)) {
    checks.push(`anillo del cuello con tronco o con poco tubo (${ringTube.toFixed(2)})`);
  }
  // Cintura escapular: la espalda alarga la clavícula, no el cuello. Lo que se corre en x con los hombros crece de 0 en
  // el costado del cuello a todo pasado el trapecio (una rampa suave: la integral de un smoothstep), así la base del
  // cuello no se mueve y no se pliega contra el tubo. Antes el hombro escalaba desde el medio del cuerpo.
  const gA = ax;
  const gB = ax + 0.6 * (J[0] - ax);
  const girdleAt = (x: number) => {
    if (x <= gA) return 0;
    if (x >= gB) return 0.5 * (gB - gA) + x - gB;
    const t = (x - gA) / (gB - gA);
    return (gB - gA) * t * t * t * (1 - 0.5 * t);
  };
  // Y se apaga hacia abajo antes de la cinta del pecho: los hombros no le cambian el contorno ni la forma al pecho.
  const girdleUp = (y: number) => smoothstep(yChest, levels.armpit, y);
  const GL = new Float32Array(nu);
  for (let v = 0; v < nu; v++) GL[v] = girdleAt(X[v]!) * girdleUp(Y[v]!);
  // El pie escala parejo con su largo (ANSUR): con la curva de nudos se mezclaba con el tobillo, que sale de ANSUR con el
  // peso y las medidas, y una persona de 135 cm tenía el pie 7 % más largo de lo que le toca. Se funde con la pierna
  // justo arriba del tobillo.
  const WF = new Float32Array(nu);
  const footX = legCx(yAnkle);
  const footZ = legCz(yAnkle);
  {
    let a = new Float32Array(nu);
    let b = new Float32Array(nu);
    for (let v = 0; v < nu; v++) a[v] = isIn(v, 'foot_l', 'foot_r') ? 1 : 0;
    for (let i = 0; i < 8; i++) {
      diffuse(adj, a, b, 0.5);
      [a, b] = [b, a];
    }
    for (let v = 0; v < nu; v++) WF[v] = isLeg(v) ? smoothstep(0.1, 0.9, a[v]!) : 0;
  }
  const MIX = new Uint8Array(nu);
  for (let v = 0; v < nu; v++) MIX[v] = WH[v] === 1 ? 2 : WH[v]! > 0 || WN[v]! > 0 || WF[v]! > 0 ? 1 : 0;
  for (let v = 0; v < nu; v++) {
    if (isIn(v, 'head') && WN[v] !== 0) checks.push(`vértice ${v} de la cabeza con peso de cuello`);
    if (Math.hypot(X[v]! - J[0], Y[v]! - J[1], Z[v]! - J[2]) < 0.02 && WN[v] !== 0) {
      checks.push(`vértice ${v} junto al hombro con peso de cuello`);
    }
    if (checks.length > 20) break;
  }

  const skip = new Uint8Array(nu);
  for (let v = 0; v < nu; v++) skip[v] = isIn(v, 'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r') ? 1 : 0;
  const geo: ShapeGeometry = {
    female,
    F,
    J,
    sT,
    cT,
    armT,
    armC1,
    armC2,
    torsoCz,
    legCx,
    legCz,
    bust,
    glute,
    yChest,
    yWaist,
    bustWall: female ? fitBustWall(X, Y, Z, N0, WA, bust) : null,
  };
  // La cinta del pecho: el tronco sin brazos alrededor de su altura (ver chestCm).
  const chestV = Int32Array.from({ length: nu }, (_, v) => v).filter(
    (v) => WA[v] === 0 && Math.abs(Y[v]! - yChest) < 0.03,
  );
  const inChest = new Uint8Array(nu);
  for (const v of chestV) inChest[v] = 1;
  const chestT = Int32Array.from({ length: tri.length / 3 }, (_, t) => t).filter(
    (t) => inChest[tri[3 * t]!] === 1 && inChest[tri[3 * t + 1]!] === 1 && inChest[tri[3 * t + 2]!] === 1,
  );
  const chest0 = hullPerimeterAtY(P0, tri, chestT, yChest);
  yield;
  // Para el lóbulo de cada patrón (ver ringFix): la cinta con sus vértices corridos a lo largo de la normal.
  const moved = Float32Array.from(P0);
  const ringVerts = (key: 'chest' | 'waist') => (key === 'chest' ? chestV : rings.waist.verts);
  const off = new Float64Array(3);
  const ringPerimeter = (
    key: 'chest' | 'waist',
    d: (v: number) => number,
    offset?: (v: number, out: Float64Array) => void,
  ) => {
    for (const v of ringVerts(key)) {
      const dv = d(v);
      if (offset) offset(v, off);
      else off.fill(0);
      moved[3 * v] = P0[3 * v]! + SGN[v]! * (dv * N0[3 * v]! + off[0]!);
      moved[3 * v + 1] = P0[3 * v + 1]! + off[1]!;
      moved[3 * v + 2] = P0[3 * v + 2]! + dv * N0[3 * v + 2]! + off[2]!;
    }
    return key === 'chest' ? hullPerimeterAtY(moved, tri, chestT, yChest) : loopLength(moved, rings.waist);
  };
  const shape = yield* buildShapeFields({
    geo,
    nv: nu,
    skip,
    X,
    Y,
    Z,
    WA,
    N0,
    hw,
    yMin,
    yMax,
    adj,
    ringPerimeter,
    ringVerts,
  });

  // 9) Franja de hombros: vértices y triángulos que pueden cruzar la altura de los deltoides (para medir "espalda").
  const yDelt = Jy - 0.035;
  const inBand = new Uint8Array(nu);
  const bandV: number[] = [];
  for (let v = 0; v < nu; v++) {
    if ((WA[v]! > 0 && AT[v]! < 0.14) || Math.abs(Y[v]! - yDelt) < 0.03) {
      inBand[v] = 1;
      bandV.push(v);
    }
  }
  const bandT: number[] = [];
  for (let t = 0; t < tri.length / 3; t++) {
    if (inBand[tri[3 * t]!] && inBand[tri[3 * t + 1]!] && inBand[tri[3 * t + 2]!]) bandT.push(t);
  }
  const inArm = (v: number) => WA[v]! > 0.5 && Math.abs(AT[v]! - tBiceps) < 0.05;
  const armBand = Int32Array.from({ length: nu }, (_, v) => v).filter(inArm);
  const armBandT = Int32Array.from({ length: tri.length / 3 }, (_, t) => t).filter(
    (t) => inArm(tri[3 * t]!) && inArm(tri[3 * t + 1]!) && inArm(tri[3 * t + 2]!),
  );
  yield;

  // La holgura nunca pide más de la que el brazo ya tiene en la plantilla: la mano relajada queda algo delante del muslo
  // y, si no, el brazo se abriría con las medidas de siempre. La holgura es la del borde de adentro del brazo contra el tronco en su misma z (hwz), no contra lo más ancho del
  // tronco. El borde sale de la malla del brazo a esa distancia del hombro (el brazo es más hondo que ancho: un círculo
  // con el radio medio lo metía en el tronco de más): cuánto se aparta del eje hacia el cuerpo en cada z de PROBE_Z.
  const probe = (t: number, gap: number, tol = 0.002): ArmProbe => {
    const c1 = armC1(t);
    const c2 = armC2(t);
    const x = J[0] + t * sT + c1 * cT;
    const y = J[1] - t * cT + c1 * sT;
    const r = armR(t);
    const dz = PROBE_Z.map((k) => k * r);
    const din = PROBE_Z.map(() => 0);
    for (let v = 0; v < nu; v++) {
      if (!(WA[v]! > 0.5) || Math.abs(AT[v]! - t) > 0.01) continue;
      const h = A2[v]! - c2;
      const l = A1[v]! - c1;
      PROBE_Z.forEach((_, k) => {
        if (Math.abs(h - dz[k]!) < 0.3 * r && l < din[k]!) din[k] = l;
      });
    }
    const b = clamp(Math.round(((y - yMin) / (yMax - yMin)) * (HWN - 1)), 0, HWN - 1);
    let clear = Infinity;
    PROBE_Z.forEach((_, k) => {
      const zb = clamp(Math.round((J[2] + c2 + dz[k]! - zLo) / zStep), 0, HWZ_N - 1);
      clear = Math.min(clear, x + din[k]! * cT - hwz[b * HWZ_N + zb]!);
    });
    // Lo que la plantilla ya se mete (el brazo apoya en el dorsal) se respeta hasta 2 mm: más que eso crecía con el
    // cuerpo y un hombre pesado quedaba con el bíceps 8 mm adentro.
    return { t, gap: Math.max(Math.min(gap, clear - tol), -0.002), dz, din };
  };
  // Del bíceps a la mano, cada 6 a 7 cm: una panza grande tiene lo más ancho entre el codo y la muñeca, y con un punto
  // en el codo y otro a 0,78 de la muñeca el antebrazo se metía en ella. Más arriba del bíceps no: ahí el brazo se funde
  // con el tronco (la axila) y la piel sigue en parte al tronco; un punto rígido ahí abría el brazo 5 a 6° en la figura
  // por defecto sin que nada atravesara.
  const fore = (u: number) => tElbow + u * (tWrist - tElbow);
  const armProbes = [
    probe(tBiceps, 0),
    probe(0.76 * tElbow, 0),
    probe(tElbow, 0.004),
    probe(fore(0.25), 0.004),
    probe(fore(0.5), 0.004),
    probe(fore(0.75), 0.004),
    probe(tWrist, 0.004),
    probe(tWrist + 0.09, 0.004),
    // La punta de los dedos: con mucha panza la mano asoma por delante del pubis y ahí no la veía nadie.
    probe(handEnd[0] - 0.015, 0.004),
  ];
  // Cuánto corren en promedio, alrededor del bíceps, un nivel de músculo y uno de grasa del brazo (zona 2).
  let mSum = 0;
  let fSum = 0;
  for (const v of arm.verts) {
    for (let s = 2 * v; s < 2 * v + 2; s++) {
      if (shape.zi[s] === 2) {
        mSum += shape.hm[s]!;
        fSum += shape.hf[s]!;
      }
    }
  }
  const armMeanShape = [mSum / arm.verts.length, fSum / arm.verts.length] as const;

  // Autochequeo: los anillos tienen que ser de la región correcta, si no la calibración miente.
  if (!rings.arm.verts.every((v) => WA[v]! > 0.999)) checks.push('anillo de brazo con vértices que no son 100 % brazo');
  for (const k of ['neck', 'chest', 'waist', 'hip', 'thigh', 'calf'] as const) {
    if (!rings[k].verts.every((v) => WA[v] === 0)) checks.push(`anillo ${k} toca vértices de brazo`);
  }
  if (shape.overflow) checks.push(`${shape.overflow} vértices con forma de más de dos zonas`);
  // Si un cambio del modelo deja el lóbulo casi sin efecto sobre su cinta, ringFix se dispara sin aviso.
  if (!shape.fix.every((v) => Math.abs(v) < 0.01)) {
    checks.push(`lóbulo de perímetro fuera de rango: ${shape.fix.join(', ')}`);
  }
  // El del busto es más grande: el busto corre la piel varios centímetros y su contorno se devuelve entero.
  if (!shape.bustLobes.every((v) => Math.abs(v) < 0.06)) {
    checks.push(`lóbulo del busto fuera de rango: ${shape.bustLobes.join(', ')}`);
  }
  const volumeL = signedVolume(P0, tri) * 1000;
  if (volumeL <= 0) checks.push('caras orientadas hacia adentro');

  // Fuerza del mapa de normales: la oclusión es baja justo en los pliegues hondos.
  const CR = new Float32Array(nu);
  let DW = new Float32Array(nu);
  for (let v = 0; v < nu; v++) {
    const body = !isIn(v, 'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r');
    DW[v] = body ? 1 : 0;
    // Solo donde hay pliegues hondos del tronco: entre el antebrazo y el costado la oclusión también es baja y ahí el
    // detalle (las venas de un brazo atlético) sí va.
    const fold = isIn(
      v,
      'chest',
      'abdomen',
      'pelvis',
      'glute_l',
      'glute_r',
      'thigh_l',
      'thigh_r',
      'upper_arm_l',
      'upper_arm_r',
    );
    CR[v] = fold ? smoothstep(0.3, 0.7, M.ao[v]! / 255) : 1;
  }
  {
    // Sin escalón en el cuello, las muñecas y los tobillos.
    let tmp = new Float32Array(nu);
    for (let i = 0; i < 6; i++) {
      diffuse(adj, DW, tmp, 0.5);
      [DW, tmp] = [tmp, DW];
    }
  }

  // Para dibujar: UV y oclusión por vértice con duplicados. La oclusión del archivo es lineal y llega a negro en los
  // pliegues más hondos: se levanta, así entre los dedos o en la axila queda una sombra y no un agujero.
  const occlusion = new Uint8Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const a = M.ao[v < nu ? v : dup[v - nu]!]! / 255;
    occlusion.fill(Math.round(255 * (0.5 + 0.5 * Math.sqrt(a))), 3 * v, 3 * v + 3);
  }

  return {
    sex,
    vertexCount: nv,
    triangleCount: tri.length / 3,
    index: M.index,
    uv: M.uv,
    tangent: M.tangent,
    occlusion,
    checks,
    buildMs: performance.now() - t0,
    volumeL,
    uniqueCount: nu,
    dup,
    tri,
    region,
    regionOf,
    adj,
    H,
    yMin,
    yMax,
    levels,
    female,
    J,
    thetaT,
    tBiceps,
    tElbow,
    tWrist,
    armT,
    knotY,
    armKnotT,
    yDelt,
    SGN,
    X,
    Y,
    Z,
    SEG,
    CW,
    phiY,
    PSEG,
    PU,
    MIX,
    WH,
    WN,
    NR,
    neckZ,
    GL,
    girdleAt,
    girdleUp,
    WF,
    footX,
    footZ,
    XC,
    ZC,
    MCL,
    BF0,
    BF1,
    BX,
    BW,
    bellF,
    bellX,
    bellW,
    WA,
    PM,
    DL,
    AT,
    A1,
    A2,
    AC1,
    AC2,
    ASEG,
    AW,
    N0,
    RL,
    NS,
    RW,
    CR,
    DW,
    sT,
    cT,
    hwz,
    zLo,
    zStep,
    shape,
    shapeGeo: geo,
    rings,
    bandV: Int32Array.from(bandV),
    bandT: Int32Array.from(bandT),
    chestV,
    chestT,
    chest0,
    armBand,
    armBandT,
    jW: splineWeights(knotY, Jy),
    jZc: zcAt(Jy),
    xcAt,
    zcAt,
    armR,
    armC1,
    armC2,
    armProbes,
    armMeanShape,
    zones: new Map(),
  };
}

/**
 * Altura del ombligo: el hoyo más hondo del perfil del frente (lo más adelante junto al plano de simetría), comparado
 * con 3 cm arriba y abajo. null si no hay un hoyo claro (más de 1 mm: el cuerpo simetrizado lo deja más playo).
 */
function findNavel(
  X: Float32Array,
  Y: Float32Array,
  Z: Float32Array,
  isArm: (v: number) => boolean,
  lo: number,
  hi: number,
): number | null {
  const STEP = 0.003;
  const SPAN = 10; // 3 cm
  const n = Math.ceil((hi - lo) / STEP) + 2 * SPAN + 1;
  const base = lo - SPAN * STEP;
  const front = new Float64Array(n).fill(-Infinity);
  for (let v = 0; v < X.length; v++) {
    if (X[v]! > 0.015 || Z[v]! < 0.03 || isArm(v)) continue; // solo la piel del frente
    const b = Math.round((Y[v]! - base) / STEP);
    if (b >= 0 && b < n && Z[v]! > front[b]!) front[b] = Z[v]!;
  }
  // Casilleros sin vértices: el promedio de los vecinos con dato.
  for (let b = 0; b < n; b++) {
    if (front[b] !== -Infinity) continue;
    let l = b - 1;
    let r = b + 1;
    while (l >= 0 && front[l] === -Infinity) l--;
    while (r < n && front[r] === -Infinity) r++;
    front[b] = l < 0 ? (front[r] ?? 0) : r >= n ? front[l]! : front[l]! + ((front[r]! - front[l]!) * (b - l)) / (r - l);
  }
  let best = 0.001;
  let at: number | null = null;
  for (let b = SPAN; b < n - SPAN; b++) {
    const dip = 0.5 * (front[b - SPAN]! + front[b + SPAN]!) - front[b]!;
    if (dip > best) {
      best = dip;
      at = base + b * STEP;
    }
  }
  return at;
}

// ---------------------------------------------------------------------------------------------
// Zonas: qué parte del cuerpo corresponde a cada medida (para resaltarla en el visor)
// ---------------------------------------------------------------------------------------------

/** Zona para resaltar: la de una medida, la de un ajuste de forma (pecho, abdomen, brazos, piernas) o la de una parte. */
export type MannequinZoneKey = MeasureKey | BodyZone | BodyExtra;

/**
 * Peso 0..1 por vértice para dibujar de la zona del cuerpo que cambia con esa medida o ese ajuste de forma. Sale de las
 * regiones del modelo, con el borde suavizado hacia adentro; la de cada parte de "Más partes", de dónde corre la piel
 * su patrón. No depende de las medidas (se calcula sobre la plantilla), así que vale para cualquier cuerpo de ese sexo.
 * Altura y peso no tienen zona, ni el busto en la figura masculina: todo en cero.
 */
export function mannequinZone(T: MannequinTemplate, key: MannequinZoneKey): Float32Array {
  const cached = T.zones.get(key);
  if (cached) return cached;
  const { uniqueCount: nu, X, Y, Z, WA, AT, region, tWrist, tElbow, levels, J } = T;
  // La región del modelo, con el borde suavizado hacia adentro: 1 en el medio y 0 en el borde y afuera.
  const soft = (...names: RegionName[]) => {
    const wanted = new Set(names.map((n) => T.regionOf[n]));
    let a = new Float32Array(nu);
    let b = new Float32Array(nu);
    for (let v = 0; v < nu; v++) a[v] = wanted.has(region[v]!) ? 1 : 0;
    const inside = a.slice();
    for (let i = 0; i < 4; i++) {
      diffuse(T.adj, a, b, 0.5);
      [a, b] = [b, a];
    }
    for (let v = 0; v < nu; v++) a[v] = inside[v]! * smoothstep(0.45, 0.9, a[v]!);
    return a;
  };
  let w: Float32Array;
  switch (key) {
    case 'height':
    case 'weight':
      // Son de todo el cuerpo: no se tiñe nada (un tinte parejo lo dejaba verdoso). La altura se muestra en el visor
      // con una regla al costado.
      w = new Float32Array(nu);
      break;
    case 'neck':
      w = soft('neck');
      break;
    case 'chest': {
      // El pecho hasta debajo de los hombros: la región sigue por la espalda alta hasta el cuello.
      w = soft('chest');
      for (let v = 0; v < nu; v++) w[v] = w[v]! * (1 - smoothstep(J[1] - 0.06, J[1], Y[v]!));
      break;
    }
    case 'waist':
    case 'abdomen':
      w = soft('abdomen');
      break;
    case 'arm':
      w = new Float32Array(nu);
      for (let v = 0; v < nu; v++) {
        const t = AT[v]!;
        w[v] = WA[v]! * smoothstep(0.02, 0.09, t) * (1 - smoothstep(tElbow - 0.03, tElbow + 0.03, t));
      }
      break;
    case 'arms':
      // El ajuste es de todo el brazo, del hombro a la muñeca (la mano no cambia).
      w = new Float32Array(nu);
      for (let v = 0; v < nu; v++) w[v] = WA[v]! * (1 - smoothstep(tWrist - 0.03, tWrist, AT[v]!));
      break;
    case 'legs':
      // Las piernas con los glúteos (el ajuste de piernas también los cambia).
      w = soft('thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'glute_l', 'glute_r');
      break;
    case 'back': {
      // Contorno de hombros: los deltoides y la franja alta del tronco.
      const top = soft('chest', 'neck');
      w = new Float32Array(nu);
      const y0 = levels.armpit;
      for (let v = 0; v < nu; v++) {
        const band = smoothstep(y0 - 0.03, y0, Y[v]!) * (1 - smoothstep(J[1] + 0.03, J[1] + 0.06, Y[v]!));
        w[v] = Math.max((1 - WA[v]!) * top[v]! * band, WA[v]! * (1 - smoothstep(0.1, 0.19, AT[v]!)));
      }
      break;
    }
    default: {
      // Una parte: donde su patrón corre la piel (sin el lóbulo que devuelve el perímetro del pecho al busto); el busto,
      // donde lo corre su campo en +1.
      const k = BODY_EXTRAS.indexOf(key);
      const fn = extraPatterns(T.shapeGeo);
      const o = new Float64Array(SHAPE_EXTRAS);
      w = new Float32Array(nu);
      let max = 0;
      for (let v = 0; v < nu; v++) {
        if (WA[v]! >= 1) continue;
        if (key === 'bust') {
          bustOffset(T.shape.bust, v, 1, o);
          w[v] = (1 - WA[v]!) * Math.hypot(o[0]!, o[1]!, o[2]!);
        } else if (T.shape.hx[SHAPE_EXTRAS * v + k] !== 0) {
          fn(X[v]!, Y[v]!, Z[v]!, o);
          w[v] = (1 - WA[v]!) * Math.max(0, o[k]!);
        }
        max = Math.max(max, w[v]!);
      }
      // Desde poco más de 0: con 0,15 el busto se pintaba solo en su mitad de abajo (donde más crece).
      for (let v = 0; v < nu; v++) w[v] = max > 0 ? smoothstep(0.08, 0.4, w[v]! / max) : 0;
    }
  }
  const out = new Float32Array(T.vertexCount);
  out.set(w);
  for (let k = 0; k < T.dup.length; k++) out[nu + k] = w[T.dup[k]!]!;
  T.zones.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Cuerpo deformable: una instancia = una copia de posiciones y normales sobre la plantilla del sexo
// ---------------------------------------------------------------------------------------------

// Cadera, muslo y pantorrilla del cuerpo por defecto (cm sobre los anillos de la plantilla): lo que pedía para él la
// regresión por IMC de antes. Lo que no se mide se mueve con ANSUR en proporción a esto, así la figura por defecto no cambia.
const LEGS_AT_DEFAULTS: Record<BodySex, { hip: number; thigh: number; calf: number }> = {
  male: { hip: 97.661, thigh: 56.046, calf: 38.31 },
  female: { hip: 96.686, thigh: 53.788, calf: 35.527 },
};
// Factor de hombros del cuerpo por defecto sobre la escala de su altura: el "marco" del pecho (ver prepare). Con eso
// el pecho por defecto conserva la forma que tenía cuando el marco era la espalda medida.
const FRAME_AT_DEFAULTS: Record<BodySex, number> = { male: 0.91946, female: 0.8972 };
// Cintura/cadera más alta en ANSUR II (4082 hombres, 1986 mujeres): el piso de la cadera contra la panza (ver calibrate).
const HIP_WAIST_MAX: Record<BodySex, number> = { male: 1.22, female: 1.1 };
// Tope de la apertura del brazo: con 28° un cuerpo pesado metía la mano en la cadera; 34° es lo que abre un brazo
// relajado sobre una cadera ancha sin que el pliegue de la axila se cierre del todo.
const MAX_ARM_ANGLE = (34 * Math.PI) / 180;
const ARM_STEP = 0.005;
// Parte del cambio de "Busto" que conserva el contorno de pecho medido (ver apply).
const BUST_KEEP = 0.5;
// Medio ancho (m, en la plantilla) de la franja del costado donde se mezclan el factor de fondo de adelante y el de atrás.
const SEAM = 0.035;
const INNER_GAP = 0.004; // transición de contacto entre los muslos, en metros

/**
 * Busto que dan las medidas en la figura femenina (el nivel de "Busto", de 0 a 0,8): lo que el pecho pasa al tórax.
 * ANSUR II no mide el bajo busto, así que el tórax es el contorno de hombros que ANSUR espera para esa altura y el peso
 * que dan los contornos (contourWeight) con la espalda y el cuello por defecto: ni el peso cargado ni la espalda ni el
 * cuello mueven el busto (antes el peso corría su frente 1 cm con el pecho quieto, y la espalda lo llevaba de 0 a 0,8).
 * Con un tórax fijo, toda mujer con más de 101 cm de pecho tenía el busto al máximo y el pliegue de la axila se cerraba.
 */
export function bustFromMeasures(m: BodyMeasures): number {
  const d = BODY_DEFAULTS.female;
  const shoulder = ANSUR.female.expectedFromHeightWeight.shoulder;
  const weight = (x: BodyMeasures) => contourWeight('female', { ...x, back: d.back, neck: d.neck });
  const thorax =
    (d.back * ansurPredict(shoulder, { stature: m.height, weight: weight(m) })) /
    ansurPredict(shoulder, { stature: d.height, weight: weight(d) });
  return clamp((m.chest / thorax - 0.93) / 0.1, 0, 0.8);
}

export type Mannequin = {
  readonly sex: BodySex;
  readonly template: MannequinTemplate;
  /** Posiciones y normales por vértice para dibujar (xyz). Son siempre los mismos buffers: deform() escribe encima. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /**
   * Tangentes por vértice para el mapa de normales (xyz + signo de la bitangente): las de la plantilla, giradas con el
   * brazo y apoyadas sobre la normal de la malla deformada. Mismos buffers en cada deform().
   */
  readonly tangents: Float32Array;
  /**
   * Fuerza del mapa de normales por vértice (1 = la del modelo): la grasa la baja (la piel se ve más lisa) y el músculo
   * la sube, igual que al relieve de la malla.
   */
  readonly detail: Float32Array;
  /** Caja del cuerpo después del último deform(). */
  readonly bounds: MannequinBounds;
  /**
   * Deforma el cuerpo a estas medidas y devuelve su caja. Dibuja el valor posible más cercano (plausibleBody, el mismo
   * que dicen los avisos) y lo que mide la malla coincide con eso (error < 0,5 %; < 1 % en espalda). Cadera, glúteos y
   * piernas, que no se miden, salen de ANSUR II con la altura y el peso de la figura (shapeWeight).
   * La forma (por defecto la neutra) cambia la forma de pecho, abdomen y brazo con los mismos perímetros medidos, y el
   * volumen de las piernas y los glúteos, que no se miden. De "Más partes", glúteos, cadera y pantorrillas cambian el
   * volumen y el busto (solo en la figura femenina; en la masculina se ignora) la forma del pecho con el mismo contorno.
   * Sin forma o con la neutra el resultado es exactamente el mismo.
   */
  deform(measures: BodyMeasures, shape?: BodyShape | null): MannequinBounds;
  /**
   * Perímetros reales (cm) de la malla tal como quedó: corta con planos, sin usar los factores del calibrador. La espalda,
   * como se mide de verdad: con los brazos al costado (la figura los abre para no atravesar la cadera).
   */
  measure(): MannequinMeasured;
};

type FreeFactor = 'neck' | 'chest' | 'waist' | 'arm' | 'sh';

/** Nivel de forma usable: fuera de rango se acota y lo que no es un número cuenta como 0. */
const shapeLevel = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? clamp(v, BODY_SHAPE_MIN, BODY_SHAPE_MAX) : 0;
};
// Cuánto corre cada nivel el "soft" del relieve de pecho, abdomen y piernas (ver apply): la grasa lo tapa un poco más
// de lo que el músculo lo marca, así músculo y grasa altos dan un cuerpo robusto de relieve suave. En el pecho menos:
// el pectoral es una placa ancha y, marcado de más, se leía como un estante. En el abdomen más: es donde el relieve
// dice "músculo".
const RELIEF_FAT = [0.25, 0.6, 0.5] as const;
const RELIEF_MUSCLE = [0.15, 0.7, 0.45] as const;
// Con -1,4 el relieve llega a 2,4 veces el de la plantilla: marcado, sin caricatura.
const SOFT_MIN = -1.4;

export function createMannequin(sexIn: BodySex, measures?: BodyMeasures, shape?: BodyShape | null): Mannequin {
  const T = getMannequinTemplate(sexIn);
  const sex = T.sex;
  const nu = T.uniqueCount;
  const nv = T.vertexCount;
  const P = new Float32Array(nv * 3);
  const N = new Float32Array(nv * 3);
  const TG = new Float32Array(nv * 4);
  // Cuánto giró cada vértice del brazo alrededor del hombro (rad, del lado de x >= 0): la tangente gira igual.
  const RA = new Float32Array(nu);
  const D = new Float32Array(nv).fill(1);
  const nk = T.knotY.length;
  const na = T.armKnotT.length;
  // Factores por nudo, con un casillero repetido en cada punta (así la interpolación no necesita casos especiales en las puntas).
  const KX = new Float64Array(nk + 2);
  const KZF = new Float64Array(nk + 2);
  const KZB = new Float64Array(nk + 2);
  const KA = new Float64Array(na + 2);
  // Cuánto corre la espalda los hombros en cada nudo (factor sobre el brazo de palanca GL; 0 lejos de los hombros).
  const KG = new Float64Array(nk + 2);
  // Fracción de panza de cada nudo, de frente y de ancho (ver prepare).
  const KEF = new Float64Array(nk + 2);
  const KEX = new Float64Array(nk + 2);
  const KY = new Float64Array(nk);
  // Mapa vertical por tramos (ver phiY en la plantilla): altura deformada en cada borde y pendiente de cada tramo.
  const PB = T.phiY;
  const VY = new Float64Array(PB.length);
  const VS = new Float64Array(PB.length - 1);
  const phi = (y: number) => {
    let k = 0;
    while (k < VS.length - 1 && y > PB[k + 1]!) k++;
    return VY[k]! + (y - PB[k]!) * VS[k]!;
  };
  // De una altura de la figura a la de la plantilla (para leer la plantilla donde cae el brazo).
  const phiInv = (y: number) => {
    let k = 0;
    while (k < VS.length - 1 && y > VY[k + 1]!) k++;
    return PB[k]! + (y - VY[k]!) / VS[k]!;
  };
  // Largo del brazo a esa distancia del hombro: hasta la muñeca con la escala del brazo, la mano con la suya.
  const armLen = (t: number) => (t <= T.tWrist ? t * st.sArm : T.tWrist * st.sArm + (t - T.tWrist) * st.sHand);
  // Factores libres: los resuelve el calibrador.
  const f: Record<FreeFactor, number> = { neck: 1, chest: 1, waist: 1, arm: 1, sh: 1 };
  // lean: 0..1, cuánto más pecho que cintura (atlético). soft: 1 = la grasa tapa el relieve muscular, < 0 = más marcado que la plantilla.
  // Escalas por altura (ver calibrate): s es la pareja (altura / plantilla); sb, la de los anchos de hueso; sArm, sHand,
  // sFoot y sHead, las de cada largo con su exponente de ANSUR.
  const st = {
    s: 1,
    sb: 1,
    sArm: 1,
    sHand: 1,
    sFoot: 1,
    sHead: 1,
    hip: 1,
    hipLean: 1,
    thigh: 1,
    calf: 1,
    knee: 1,
    ankle: 1,
    wrist: 1,
    lean: 0,
    soft: 0,
    bustAuto: 0,
    rho: 1,
    bone: 1,
    delt: 0,
    belly: 0,
    bellyF: 0,
    bellyX: 0,
    sag: 0,
    fatBody: 0,
    theta: T.thetaT,
    dTheta: 0,
    sinD: 0,
    cosD: 1,
    Jx: 0,
    Jy: 0,
    Jz: 0,
  };
  const bounds: MannequinBounds = { yMin: 0, yMax: 0, xMax: 0, zMin: 0, zMax: 0 };
  // Forma: nivel de músculo y de grasa por zona (el último casillero, el vacío, vale siempre 0) y cuánto corre el relieve
  // en pecho, abdomen y piernas. Con todo en 0 (shaped = false) apply ni mira la forma: da exactamente lo mismo que antes.
  const LM = new Float64Array(SHAPE_ZONES + 1);
  const LF = new Float64Array(SHAPE_ZONES + 1);
  // Nivel de cada parte de "Más partes" (glúteos, cadera, pantorrillas, busto); extraShaped = alguna no es 0.
  const LX = new Float64Array(SHAPE_EXTRAS);
  const BO = new Float64Array(3); // desplazamiento del busto de un vértice (ver apply)
  const RSOFT = new Float64Array(3);
  let shaped = false;
  let extraShaped = false;
  let torsoShaped = false; // alguna zona que no es el brazo: puede correr el costado del tronco
  function setShape(s: BodyShape | null | undefined) {
    shaped = false;
    for (let z = 0; z < SHAPE_ZONES; z++) {
      const level = s?.[BODY_ZONES[z]!];
      LM[z] = shapeLevel(level?.muscle);
      LF[z] = shapeLevel(level?.fat);
      if (LM[z] || LF[z]) shaped = true;
    }
    extraShaped = false;
    for (let k = 0; k < SHAPE_EXTRAS; k++) {
      const extra = BODY_EXTRAS[k]!;
      // En la figura masculina no hay busto: se ignora (y no cuenta para "con forma").
      LX[k] = extra === 'bust' && !T.female ? 0 : shapeLevel(s?.extras?.[extra]);
      if (LX[k]) extraShaped = true;
    }
    if (extraShaped) shaped = true;
    // Las partes son todas del tronco y las piernas.
    torsoShaped = !!(LM[0] || LF[0] || LM[1] || LF[1] || LM[3] || LF[3]) || extraShaped;
    RSOFT[0] = RELIEF_FAT[0] * LF[0]! - RELIEF_MUSCLE[0] * LM[0]!;
    RSOFT[1] = RELIEF_FAT[1] * LF[1]! - RELIEF_MUSCLE[1] * LM[1]!;
    RSOFT[2] = RELIEF_FAT[2] * LF[3]! - RELIEF_MUSCLE[2] * LM[3]!;
  }

  const at = (arr: Float64Array, w: SplineWeights) =>
    w[1] * arr[w[0]]! + w[2] * arr[w[0] + 1]! + w[3] * arr[w[0] + 2]! + w[4] * arr[w[0] + 3]!;
  const setKnot = (k: number, x: number, zf = x, zb = zf) => {
    KX[k + 1] = x;
    KZF[k + 1] = zf;
    KZB[k + 1] = zb;
  };

  // Cuánto se corre hacia afuera el costado del tronco en esa franja con la forma pedida (los costados de la panza con
  // grasa, el muslo): el brazo se abre eso de más para no atravesarlo. Nunca menos que sin forma.
  const sideGrowth = (b: number) => {
    const sd = T.shape.side;
    let g = 0;
    // La zona del brazo (2) no: cerca de la axila el costado lleva algo de su patrón, y el brazo se apartaría de sí mismo.
    for (let z = 0; z < SHAPE_ZONES; z++) {
      if (z !== 2) g += LM[z]! * sd[8 * b + 2 * z]! + LF[z]! * sd[8 * b + 2 * z + 1]!;
    }
    return g > 0 ? g : 0;
  };

  // "Más partes" (la cadera, sobre todo) corre el costado justo donde cuelga la mano, y los puntos de prueba no lo ven:
  // la mano asoma más que su radio medio y con la holgura de la prueba, en un cuerpo pesado con cadera +2 la mano se
  // metía en la cadera. El brazo se abre lo que crece el costado a la altura de la muñeca y de la mano: la mano queda
  // a la misma distancia de la cadera que sin la parte.
  function handRoom(th: number): number {
    const s = Math.sin(th);
    const c = Math.cos(th);
    let room = 0;
    // Cada 3 cm de la mano: con dos puntos, un corrimiento de 1 mm en la altura de la mano (las proporciones por tramo)
    // dejaba sin cubrir la franja de la cadera que más crece y la mano se acercaba 1,3 mm.
    for (let t = T.tWrist; t <= T.armKnotT[T.armKnotT.length - 1]!; t += 0.03) {
      const len = armLen(t);
      const yT = phiInv(st.Jy - len * c + st.sArm * T.armC1(t) * s);
      const b = clamp(((yT - T.yMin) / (T.yMax - T.yMin)) * (HWN - 1), 0, HWN - 1) | 0;
      let g = 0;
      for (let k = 0; k < SHAPE_EXTRAS; k++) g += LX[k]! * T.shape.sideX[SHAPE_EXTRAS * b + k]!;
      // Girar dθ alrededor del hombro corre hacia afuera un punto a distancia r del hombro r·cos(θ)·dθ.
      if (g > 0) room = Math.max(room, (g * at(KX, splineWeights(T.knotY, yT))) / (len * c));
    }
    return room;
  }

  // El menor ángulo (desde el de la plantilla) con el que ningún punto de prueba del brazo atraviesa el tronco; `side`:
  // con lo que la forma corre el costado del tronco.
  // Lo que no cambia con el ángulo, por punto de prueba (se llena en armAngle; se llama decenas de veces por deform).
  const probeW = T.armProbes.map(({ t }) => splineWeights(T.armKnotT, t));
  const probeLen = new Float64Array(T.armProbes.length);
  const probeC1 = new Float64Array(T.armProbes.length);
  const probeR = new Float64Array(T.armProbes.length);
  const probeZ = new Float64Array(T.armProbes.length);
  // En cada fondo de su corte, el borde de adentro del brazo tiene que quedar afuera del tronco deformado en esa misma
  // z. Antes se probaba contra lo más ancho del tronco en cualquier z, con una holgura negativa en el bíceps para
  // compensar, y el pecho o la panza que crecen hacia adelante no contaban.
  function armClear(i: number, s: number, c: number, side: boolean): boolean {
    const sb = st.sb;
    const len = probeLen[i]!;
    const c1 = probeC1[i]!;
    const r = probeR[i]!;
    const { dz: pz, din, gap } = T.armProbes[i]!;
    const yT = phiInv(st.Jy - len * c + c1 * s);
    // Todo continuo en la altura y el fondo (la tabla se interpola, los nudos se leen en yT): con casilleros redondeados
    // el ancho del tronco saltaba entre un ángulo y el siguiente, y arrastrando el pecho la mano pegaba saltos de 2 cm.
    const fb = clamp(((yT - T.yMin) / (T.yMax - T.yMin)) * (HWN - 1), 0, HWN - 1);
    const b0 = Math.min(HWN - 2, fb | 0);
    const tb = fb - b0;
    const b = tb < 0.5 ? b0 : b0 + 1;
    const w = splineWeights(T.knotY, yT);
    const bw = st.belly > 0 ? T.bellW(yT) : 0;
    const kx = at(KX, w) + (bw > 0 ? bw * st.bellyX * (T.bellX(yT) - at(KEX, w)) : 0);
    const kzf = at(KZF, w) + (bw > 0 ? bw * st.bellyF * (T.bellF(yT, st.sag) - at(KEF, w)) : 0);
    const kzb = at(KZB, w);
    const kg = at(KG, w);
    const xc = T.xcAt(yT);
    const zc = T.zcAt(yT);
    const grow = side && shaped ? sideGrowth(b) : 0;
    const xArm = st.Jx + len * s + c1 * c;
    const need = gap * sb;
    for (let k = 0; k < pz.length; k++) {
      // De la z del brazo (en la figura) a la de la plantilla, con el fondo de adelante o de atrás de esa altura.
      const dz = probeZ[i]! + r * pz[k]! - zc * sb;
      const zt = zc + dz / (dz >= 0 ? kzf : kzb);
      const fz = clamp((zt - T.zLo) / T.zStep, 0, HWZ_N - 1);
      const z0 = Math.min(HWZ_N - 2, fz | 0);
      const tz = fz - z0;
      const i0 = b0 * HWZ_N + z0;
      let h00 = T.hwz[i0]!;
      let h01 = T.hwz[i0 + 1]!;
      let h10 = T.hwz[i0 + HWZ_N]!;
      let h11 = T.hwz[i0 + HWZ_N + 1]!;
      const top = Math.max(h00, h01, h10, h11);
      if (top === 0) continue;
      // Un casillero sin tronco (el borde de adelante o de atrás) cuenta como el más ancho de al lado: del lado seguro.
      if (h00 === 0) h00 = top;
      if (h01 === 0) h01 = top;
      if (h10 === 0) h10 = top;
      if (h11 === 0) h11 = top;
      const hx = (1 - tb) * ((1 - tz) * h00 + tz * h01) + tb * ((1 - tz) * h10 + tz * h11);
      const wide = xc * sb + (hx - xc + grow) * kx + kg * T.girdleAt(hx) * T.girdleUp(yT);
      if (xArm + r * din[k]! * c < wide + need) return false;
    }
    return true;
  }
  function armAngle(side: boolean): number {
    T.armProbes.forEach(({ t }, i) => {
      probeLen[i] = armLen(t);
      probeC1[i] = st.sArm * T.armC1(t);
      // El corte del brazo escala con su factor radial (r es esa escala: dz y din ya están en metros de la plantilla).
      probeR[i] = at(KA, probeW[i]!);
      probeZ[i] = st.Jz + st.sArm * T.armC2(t);
    });
    const clear = (th: number) => {
      const s = Math.sin(th);
      const c = Math.cos(th);
      for (let i = 0; i < T.armProbes.length; i++) if (!armClear(i, s, c, side)) return false;
      return true;
    };
    // El menor ángulo de la grilla de ARM_STEP desde el de la plantilla que no atraviesa. Se busca desde el de la llamada
    // anterior (calibrate lo vuelve a poner en el de la plantilla, así que da siempre lo mismo), de a 8 pasos y después
    // de a uno: entre una medición y otra el brazo casi no se mueve. Supone que abrir más no vuelve a atravesar; con el
    // ancho del tronco continuo casi siempre es así, y si no, el brazo queda a lo sumo un poco más abierto.
    const lo = T.thetaT - 1e-9;
    let th = clamp(st.theta, T.thetaT, MAX_ARM_ANGLE);
    if (clear(th)) {
      while (th - 8 * ARM_STEP > lo && clear(th - 8 * ARM_STEP)) th -= 8 * ARM_STEP;
    } else {
      while (th < MAX_ARM_ANGLE && !clear(th)) th += 8 * ARM_STEP;
      th = Math.min(th, MAX_ARM_ANGLE);
    }
    while (th - ARM_STEP > lo && clear(th - ARM_STEP)) th -= ARM_STEP;
    return th;
  }
  // Ángulo del brazo del mismo cuerpo sin forma (ver prepare), o null sin forma.
  let armLock: number | null = null;
  let lockKey = '';

  // De los factores a los nudos de escala de cada región. `angle`: también el ángulo del brazo (solo lo necesitan la
  // espalda y la figura final: girar el brazo no cambia ni el anillo del bíceps ni los del tronco).
  function prepare(angle = true) {
    // El hombro y el deltoides arrancan de la escala pareja (s), no de la de hueso (sb): los rodean la espalda y el pecho
    // medidos, y con la de hueso el pliegue de atrás de la axila se cerraba hasta 90° en las alturas de 150 a 165 cm.
    const { s, sb, lean: lam } = st;
    const C = f.chest;
    const Hp = st.hip;
    // Cintura escapular: los hombros neutros (los del cuerpo por defecto a esta escala) y lo que se corren para que el
    // hueso tenga el ancho de ANSUR (st.bone, ver calibrate), sobre el brazo de palanca GL (ver buildTemplate).
    const N0 = s * frameRef;
    // Lo blando de los hombros (deltoides y el fondo de atrás): lo resuelve el calibrador con la espalda. Si ya no da
    // (q < 0,6: un cuerpo con forma y el brazo muy abierto), el hueso también se angosta: si no, la espalda medía de más.
    const q = f.sh;
    st.delt = q - 1;
    const G = st.bone * (q < 0.6 ? Math.sqrt(q / 0.6) : 1);
    const gd = ((G - 1) * T.J[0] * N0) / T.girdleAt(T.J[0]);
    // Pecho: hasta el tamaño del "marco" (el hueso, que solo depende de la altura) crece parejo. Lo que sobra va
    // adelante si es grasa o busto, y a los costados y atrás (dorsales, espalda alta) si el cuerpo es atlético: de ahí
    // sale la "V". Antes el marco era la espalda medida y achicarla angostaba el pecho y lo sacaba en punta.
    const F0 = sb * frameRef;
    const cBase = Math.min(C, F0);
    const cE = Math.max(0, C - F0);
    // Con una espalda chica para ese pecho (rho < 1), el tórax de arriba es más angosto y más hondo: el calibrador del
    // pecho devuelve el contorno con el fondo. Si no, los hombros tenían que meterse en el costado del pecho y la piel
    // de la axila se plegaba. Con una espalda grande no se ensancha: eso lo hacen los hombros.
    const narrow = Math.min(1, st.rho);
    const Cx0 = cBase + mix(0.5, 1.05, lam) * cE;
    const Cx = Cx0 * narrow ** 0.3;
    const CxA = Cx0 * narrow;
    // Un tórax voluminoso gana profundidad también hacia atrás. Todo al frente formaba una repisa.
    const depth = mix(lam, 0.55, st.belly);
    const Czf = cBase + mix(1.5, 0.9, depth) * cE;
    const Czb = cBase + mix(0.65, 1.15, depth) * cE;
    // Panza: hasta la cintura "magra" crece pareja; lo que sobra va casi todo hacia adelante, algo a los costados y poco atrás.
    const lean = 0.5 * (C + st.hipLean);
    const base = Math.min(f.waist, lean);
    const E = Math.max(0, f.waist - lean);
    const Wx = base + 0.45 * E;
    const Wzf = base + 2.9 * E;
    const Wzb = base + 0.25 * E;
    const sag = clamp(E / 0.3, 0, 1); // con mucha panza el punto más saliente baja del ombligo
    // Fondo del tórax a la altura de los hombros: sigue al pecho solo en parte (un busto grande no agranda la espalda alta).
    const SHzf = mix(s, Czf, 0.3);
    // Atrás lleva también lo blando de los hombros; en el trapecio y el cuello no (con q chico se plegaba la nuca).
    const SHzb0 = mix(s, Czb, 0.4 + 0.3 * lam);
    const SHzb = SHzb0 * q;
    setKnot(K.foot, st.sFoot);
    setKnot(K.ankle, st.ankle);
    setKnot(K.calf, st.calf);
    setKnot(K.knee, st.knee);
    // Con mucha panza el frente del muslo acompaña un poco: si no, la panza queda colgando como un delantal.
    setKnot(K.thigh, st.thigh, mix(st.thigh, Math.max(st.thigh, Wzf), 0.1 * sag), st.thigh);
    const cr = 0.5 * (st.thigh + Hp);
    // La panza es redonda de perfil: tiene el máximo entre el ombligo y el bajo vientre y vuelve en curva hasta el
    // pubis, y deja marcado el pliegue debajo del pecho (sin él, el tronco era un barril).
    // De costado, la entrepierna es el arranque de la cadera: el ancho sigue más a la cadera que al muslo (con el
    // promedio, un muslo grueso dejaba un escalón de 5 cm en el costado, justo debajo de la cadera).
    setKnot(K.crotch, mix(Hp, st.thigh, 0.3), mix(cr, Wzf, 0.15 + 0.1 * sag), cr);
    setKnot(K.hip, mix(Hp, Wx, 0.3), mix(Hp, Wzf, 0.5 + 0.12 * sag), Hp);
    setKnot(K.lowBelly, mix(Hp, Wx, 0.65), mix(Hp, Wzf, 0.92), mix(Hp, Wzb, 0.5));
    setKnot(K.waist, Wx, Wzf, Wzb);
    setKnot(K.underbust, mix(Cx, Wx, 0.5), mix(Czf, Wzf, 0.42), mix(Czb, Wzb, 0.5));
    // La parte de esos nudos que es panza (fracción de lo que sobra), para cambiarla por el perfil redondo (ver apply).
    KEF.fill(0);
    KEX.fill(0);
    KEF.set([0.15 + 0.1 * sag, 0.5 + 0.12 * sag, 0.92, 1, 0.42], K.crotch + 1);
    KEX.set([0, 0.3, 0.65, 1, 0.5], K.crotch + 1);
    // st.belly (cuánto manda el perfil redondo) sale de la panza sobre la altura (ver calibrate).
    st.bellyF = 2.9 * E * st.belly;
    st.bellyX = 0.45 * E * st.belly;
    st.sag = sag;
    setKnot(K.chest, Cx, Czf, Czb);
    setKnot(K.armpit, mix(CxA, N0, 0.5), mix(Czf, SHzf, 0.5), mix(Czb, SHzb, 0.5));
    setKnot(K.shoulder, N0, SHzf, SHzb);
    setKnot(K.shoulderTop, N0, SHzf, SHzb);
    KG.fill(0);
    KG[K.armpit + 1] = 0.5 * gd;
    KG[K.shoulder + 1] = gd;
    KG[K.shoulderTop + 1] = gd;
    KG[K.trap + 1] = 0.5 * gd;
    // Arriba, el tronco va a mitad de camino entre el hombro y el cuello del cuerpo por defecto a esta escala, nunca el
    // cuello medido: el cuello es un tubo aparte que se funde con él y la cabeza va rígida (ver apply). Antes el trapecio
    // era 90 % cuello medido y un cuello grueso abría los hombros como una capa; con el hombro solo, una espalda chica
    // achicaba el trapecio contra el cuello y daba vuelta la piel.
    const nRef = s * neckRef;
    for (const k of [K.trap, K.neck, K.neckTop, K.jaw, K.top]) {
      setKnot(k, mix(N0, nRef, 0.5), mix(SHzf, nRef, 0.5), mix(SHzb0, nRef, 0.5));
    }
    for (const A of [KX, KZF, KZB]) {
      A[0] = A[1]!;
      A[nk + 1] = A[nk]!;
    }
    // El bíceps lleva el factor que calibra su perímetro. El resto del brazo sigue a ese factor sin la parte que solo
    // compensa la forma: si no, con menos grasa (que achica el bíceps y el calibrador lo devuelve agrandando) el
    // antebrazo y el hombro engordaban.
    const Am = f.arm;
    const A = shaped ? Am * (1 + (LM[2]! * T.armMeanShape[0] + LF[2]! * T.armMeanShape[1]) / T.armR(T.tBiceps)) : Am;
    // Hacia la axila el brazo engorda menos que en el bíceps: con todo parejo, un brazo de 55 cm era un globo que se
    // metía en el costado del pecho y dejaba una costura en la axila.
    const Ah = 0.5 * (Am + A);
    KA[1] = mix(s, A, 0.4);
    // El del deltoides, sin la compensación de la forma: si el bíceps con más músculo achicaba el hombro, el contorno de
    // la espalda se achicaba y el calibrador abría los hombros (el brazo entero se corría hacia afuera).
    KA[2] = mix(s, A, 0.68);
    KA[3] = Am;
    // El antebrazo sigue al brazo medido y no al peso; la muñeca sale de ANSUR (el bíceps casi no la mueve) y la mano
    // escala pareja, con su largo.
    KA[4] = mix(sb, Ah, 0.5);
    KA[5] = mix(sb, A, 0.55);
    KA[6] = st.wrist;
    KA[7] = st.sHand;
    KA[0] = KA[1]!;
    KA[na + 1] = KA[na]!;
    // Articulación del hombro: se mueve con el tronco (la altura, st.Jy, sale del mapa vertical en calibrate).
    const jw = T.jW;
    const J = T.J;
    const dz = J[2] - T.jZc;
    st.Jx = J[0] * at(KX, jw) + at(KG, jw) * T.girdleAt(J[0]);
    const tb = clamp((dz + SEAM) / (2 * SEAM), 0, 1); // misma mezcla adelante-atrás que en apply()
    st.Jz = T.jZc * sb + dz * mix(at(KZB, jw), at(KZF, jw), tb * tb * (3 - 2 * tb));
    if (!angle) return;
    // Ángulo del brazo: el de la plantilla, y se abre lo justo para no atravesar cadera ni panza. Con forma, la pose es
    // la del mismo cuerpo sin forma (armLock) más lo que se abre porque el costado del tronco creció: la forma del brazo
    // y los hombros que el calibrador corre para conservar la espalda no la mueven.
    const th =
      (armLock === null
        ? armAngle(true)
        : torsoShaped
          ? Math.max(T.thetaT, armLock + armAngle(true) - armAngle(false))
          : armLock) + (extraShaped ? handRoom(armLock ?? T.thetaT) : 0);
    st.theta = th;
    st.dTheta = th - T.thetaT;
    st.sinD = Math.sin(st.dTheta);
    st.cosD = Math.cos(st.dTheta);
  }

  // Aplica la deformación a una lista de vértices únicos (o a todos). Con withDetail también deja la fuerza del mapa de
  // normales de cada vértice.
  function apply(list: Int32Array | null, withDetail: boolean) {
    const { s: sU, sb, sArm, sHand, sFoot, sHead, Jx, Jy, Jz, dTheta, sinD, cosD, soft, bustAuto } = st;
    const { belly, bellyF, bellyX, sag, delt } = st;
    const { tWrist: tW, footX: fX, footZ: fZ } = T;
    const sTrunk = VS[2]!; // pendiente vertical del tronco (de la entrepierna a la horquilla), donde cuelga el brazo
    // Tubo del cuello: lo que el cuello crece de más va más adelante (papada) que atrás. Solo depende del cuello medido.
    const Nx = f.neck;
    const nE = Math.max(0, Nx - 1);
    const Nzf = Nx * (1 + 0.3 * nE);
    const Nzb = Nx * (1 - 0.1 * nE);
    const nBase = sU * neckRef; // el cuello del cuerpo por defecto a esta altura
    const zA = T.neckZ;
    // El busto que dan las medidas, y el control encima: "Mucho menos" deja el pecho casi plano igual (-2) y "Mucho
    // más" suma algo menos sobre un busto que ya es grande.
    const u = LX[3]!;
    const bustLevel =
      u >= 0 ? bustAuto + u * (1 - bustAuto / 4) : bustAuto + (u / BODY_SHAPE_MIN) * (BODY_SHAPE_MIN - bustAuto);
    const extrasOn = extraShaped || bustAuto !== 0;
    const {
      SGN,
      X,
      Z,
      SEG,
      CW,
      PSEG,
      PU,
      MIX,
      WH,
      WN,
      NR,
      WF,
      GL,
      XC,
      ZC,
      MCL,
      BF0,
      BF1,
      BX,
      BW,
      WA,
      PM,
      DL,
      AT,
      A1,
      A2,
      AC1,
      AC2,
      ASEG,
      AW,
      N0,
      RL,
      NS,
      RW,
    } = T;
    const { sT, cT } = T;
    const { zi: ZI, hm: HM, hf: HF, rz: RZ, hx: HX, hb: HB, bust: BF } = T.shape;
    // Decisión: la mitad de lo que el control agrega o saca de busto conserva el contorno del pecho medido (el tórax
    // se angosta o se ensancha) y la otra mitad lo cambia en la figura (el número no cambia). Conservarlo entero pedía
    // angostar tanto los costados que quedaba un pliegue debajo de los brazos. El busto que dan las medidas (bustAuto)
    // sí lo conserva entero. El calibrador mide con la mitad (list != null: son sus pasadas); la figura final, con todo.
    const calLevel = bustAuto + BUST_KEEP * (bustLevel - bustAuto);
    const bustRing = bustLobeAt(T.shape.bustLobes, calLevel);
    const level = list ? calLevel : bustLevel;
    const n = list ? list.length : nu;
    for (let i = 0; i < n; i++) {
      const v = list ? list[i]! : i;
      const g = 3 * v;
      const mix = MIX[v]!;
      if (mix === 2) {
        // La cabeza, rígida: solo la altura la cambia, con la misma escala en x, y, z (ni forma ni relieve la tocan).
        const pk = PSEG[v]!;
        P[g] = SGN[v]! * sHead * X[v]!;
        P[g + 1] = VY[pk]! + PU[v]! * (VY[pk + 1]! - VY[pk]!);
        P[g + 2] = zA * sb + (Z[v]! - zA) * sHead;
        continue;
      }
      const k = SEG[v]!;
      const c = 4 * v;
      const w0 = CW[c]!;
      const w1 = CW[c + 1]!;
      const w2 = CW[c + 2]!;
      const w3 = CW[c + 3]!;
      // Relieve muscular: se escala la superficie alisada y el relieve se suma después, al tamaño del cuerpo (s) y no
      // al del factor de la zona (una panza que escala el frente 3 veces no agranda el ombligo 3 veces). Se aplana con
      // la grasa (soft > 0) o se marca más (soft < 0). La forma por zona lo corre más: cada vértice según de qué zona
      // es su relieve.
      let x0 = X[v]!;
      let z0 = Z[v]!;
      let at0 = AT[v]!;
      let a10 = A1[v]!;
      let a20 = A2[v]!;
      let rx = 0;
      let rz = 0;
      const rw = RW[v]!;
      if (rw > 0) {
        let sv = soft;
        if (shaped) {
          // En un cuerpo con mucha panza (soft cerca de 1) la forma casi no marca el relieve: abdominales marcados sobre
          // un tronco de barril se leían como una grilla pegada.
          const kk = soft > 0 ? 1 - 0.85 * soft : 1;
          sv += kk * (RZ[g]! * RSOFT[0]! + RZ[g + 1]! * RSOFT[1]! + RZ[g + 2]! * RSOFT[2]!);
          sv = clamp(sv, SOFT_MIN, 1);
        }
        const rl = RL[v]!;
        x0 -= rl * NS[g]!;
        z0 -= rl * NS[g + 2]!;
        const keep = (1 - sv) * rl * sU;
        rx = keep * NS[g]!;
        rz = keep * NS[g + 2]!;
        if (withDetail) D[v] = clamp(1 - rw * (sv > 0 ? 0.8 : 0.45) * sv, 0.2, 1.65);
      }
      // Forma por zona: la superficie se corre a lo largo de su normal (la del tronco en x, z; la del brazo en su
      // marco). Antes de escalar: el calibrador mide con la forma ya puesta.
      let oy = 0;
      if (shaped || extrasOn) {
        const s = 2 * v;
        const zA = ZI[s]!;
        const zB = ZI[s + 1]!;
        const fat = LF[zA]! * HF[s]! + LF[zB]! * HF[s + 1]!;
        // La grasa también cubre las venas y estrías del mapa de normales, incluso en brazos sin relieve geométrico.
        if (withDetail && fat > 0) D[v] = D[v]! * (1 - 0.55 * smoothstep(0, 0.012, fat));
        let d = LM[zA]! * HM[s]! + LM[zB]! * HM[s + 1]! + fat;
        if (extrasOn) {
          const e = SHAPE_EXTRAS * v;
          d += LX[0]! * HX[e]! + LX[1]! * HX[e + 1]! + LX[2]! * HX[e + 2]! + bustRing * HB[v]!;
          // El busto se corre con su propio campo (x, y, z; ver bustField), no a lo largo de la normal.
          bustOffset(BF, v, level, BO);
          const ox = BO[0]!;
          const oz = BO[2]!;
          oy = BO[1]!;
          x0 += ox;
          z0 += oz;
          at0 += ox * sT - oy * cT;
          a10 += ox * cT + oy * sT;
          a20 += oz;
        }
        if (d !== 0) {
          const n0 = N0[g]!;
          const n1 = N0[g + 1]!;
          const n2 = N0[g + 2]!;
          x0 += d * n0;
          z0 += d * n2;
          at0 += d * (n0 * sT - n1 * cT);
          a10 += d * (n0 * cT + n1 * sT);
          a20 += d * n2;
        }
      }
      const xc = XC[v]!;
      const zc = ZC[v]!;
      const dx = x0 - xc;
      const dz = z0 - zc;
      let sx = w0 * KX[k]! + w1 * KX[k + 1]! + w2 * KX[k + 2]! + w3 * KX[k + 3]!;
      // Panza grande: lo que la curva de nudos le da de panza se cambia por el perfil redondo.
      let bf = 0;
      const bw = BW[v]!;
      if (belly > 0 && bw > 0) {
        const ef = w0 * KEF[k]! + w1 * KEF[k + 1]! + w2 * KEF[k + 2]! + w3 * KEF[k + 3]!;
        const ex = w0 * KEX[k]! + w1 * KEX[k + 1]! + w2 * KEX[k + 2]! + w3 * KEX[k + 3]!;
        bf = bw * bellyF * (BF0[v]! + (BF1[v]! - BF0[v]!) * sag - ef);
        sx += bw * bellyX * (BX[v]! - ex);
      }
      // Fondo: un factor para adelante y otro para atrás. En el costado (dz cerca de 0) se pasa de uno a otro de a
      // poco: con un corte seco, una panza grande dejaba una arista vertical en el flanco.
      const KZ = dz >= 0 ? KZF : KZB;
      let sz = w0 * KZ[k]! + w1 * KZ[k + 1]! + w2 * KZ[k + 2]! + w3 * KZ[k + 3]! + (dz >= 0 ? bf : 0);
      if (dz < SEAM && dz > -SEAM) {
        const KO = dz >= 0 ? KZB : KZF;
        const so = w0 * KO[k]! + w1 * KO[k + 1]! + w2 * KO[k + 2]! + w3 * KO[k + 3]! + (dz >= 0 ? 0 : bf);
        const tb = (dz + SEAM) / (2 * SEAM);
        const fb = tb * tb * (3 - 2 * tb);
        const szf = dz >= 0 ? sz : so;
        const szb = dz >= 0 ? so : sz;
        sz = szb + (szf - szb) * fb;
      }
      // Los hombros se corren sobre su brazo de palanca (0 en la base del cuello): la espalda alarga la clavícula.
      const sg = w0 * KG[k]! + w1 * KG[k + 1]! + w2 * KG[k + 2]! + w3 * KG[k + 3]!;
      let x = xc * sb + dx * sx + sg * GL[v]! + rx;
      const pk = PSEG[v]!;
      let y = VY[pk]! + PU[v]! * (VY[pk + 1]! - VY[pk]!) + oy * VS[pk]!;
      let z = zc * sb + dz * sz + rz;
      if (mix) {
        const wh = WH[v]!;
        const wn = WN[v]!;
        const wf = WF[v]!;
        if (wh + wn > 0) {
          // Cuello y cabeza: el tubo escala alrededor de su eje solo con el cuello medido, y la cabeza, rígida, con una
          // sola escala (la de la altura) en x, y, z. La altura de los dos ya es la del mapa vertical: arriba del mentón
          // su pendiente es sHead, así que la cabeza no se deforma. Lo que falta hasta 1 sigue al tronco.
          const da = z0 - zA;
          const tb = clamp((da + SEAM) / (2 * SEAM), 0, 1);
          const nz = Nzb + (Nzf - Nzb) * tb * tb * (3 - 2 * tb);
          // Afuera del anillo, lo que el cuello tiene de más o de menos contra el de esta altura se corre menos (es
          // tejido, no escala): un cuello grueso para la altura (41 cm con 135) armaba un collar en la base del cuello.
          const nr = NR[v]!;
          const ex = nBase + (Nx - nBase) * nr;
          const ez = nBase + (nz - nBase) * nr;
          const wt = 1 - wn - wh;
          x = wt * x + (wn * ex + wh * sHead) * x0;
          z = wt * z + (wn + wh) * zA * sb + (wn * ez + wh * sHead) * da;
        }
        if (wf > 0) {
          // El pie, parejo alrededor del tobillo (su altura ya va con sFoot en el mapa vertical).
          x += wf * (fX * sb + (x0 - fX) * sFoot - x);
          z += wf * (fZ * sb + (z0 - fZ) * sFoot - z);
        }
      }
      const m = MCL[v]!;
      if (m > 0) {
        // Al ensanchar la cadera el lado interno del muslo también se llena, sin cruzar el eje.
        if (sx > sb && x0 < 0.08 && xc < 0.08) x -= (sx - sb) * (0.08 - x0) * (1 - xc / 0.08) * (m / INNER_GAP);
        if (x < m) x = m * Math.exp((x - m) / m);
      }
      const wa = WA[v]!;
      if (wa > 0) {
        // Brazo: escala a lo largo y radial alrededor de su eje; después todo gira alrededor del hombro un ángulo
        // proporcional al peso (giro mezclado, no posiciones mezcladas: el hombro se dobla sin perder volumen). Debajo
        // de la axila sí se mezclan las posiciones (PM, ver buildTemplate).
        const ak = ASEG[v]!;
        // El deltoides lleva además lo blando de los hombros (st.delt, ver prepare); el anillo del bíceps no.
        const sa =
          (AW[c]! * KA[ak]! + AW[c + 1]! * KA[ak + 1]! + AW[c + 2]! * KA[ak + 2]! + AW[c + 3]! * KA[ak + 3]!) *
          (1 + delt * DL[v]!);
        // A lo largo: el brazo con su escala hasta la muñeca y la mano con la suya (las dos de ANSUR). Donde el brazo se
        // funde con el tronco (la axila) se estira como el tronco: con 1 % de diferencia, el pliegue de atrás de la axila
        // se cerraba hasta 110° en una persona de 135 cm.
        const sl = wa < 1 ? sTrunk + (sArm - sTrunk) * wa : sArm;
        const t = at0 <= tW ? at0 * sl : tW * sl + (at0 - tW) * sHand;
        const ac1 = AC1[v]!;
        const ac2 = AC2[v]!;
        const r1 = ac1 * sl + (a10 - ac1) * sa;
        const r2 = ac2 * sl + (a20 - ac2) * sa;
        const ux = t * sT + r1 * cT;
        const uy = -t * cT + r1 * sT;
        const wc = 1 - wa;
        const bx = wc * (x - Jx) + wa * ux;
        const by = wc * (y - Jy) + wa * uy;
        const bz = wc * z + wa * (Jz + r2);
        let cr = cosD;
        let sr = sinD;
        if (wa < 1) {
          cr = Math.cos(wa * dTheta);
          sr = Math.sin(wa * dTheta);
        }
        if (withDetail) RA[v] = wa * dTheta;
        let rx = cr * bx - sr * by;
        let ry = sr * bx + cr * by;
        const pm = PM[v]!;
        if (pm > 0) {
          // El tronco quieto y el brazo girado entero, mezclados por posición.
          rx += pm * (wc * (x - Jx) + wa * (cosD * ux - sinD * uy) - rx);
          ry += pm * (wc * (y - Jy) + wa * (sinD * ux + cosD * uy) - ry);
        }
        x = Jx + rx;
        y = Jy + ry;
        z = bz;
      }
      P[g] = SGN[v]! * x;
      P[g + 1] = y;
      P[g + 2] = z;
    }
  }

  // Busca el factor con el que measureCm() da el objetivo y devuelve el error relativo con el que arrancó. Avanza por
  // secante, pero sin salirse nunca del intervalo donde ya se sabe que está la solución (la medida crece con el
  // factor): si la secante se va afuera, parte el intervalo al medio. Así una secante nunca se va a un tope y se queda
  // ahí (pasaba cuando la espalda se medía con el brazo abierto, que se abre de a pasos).
  function solve(key: FreeFactor, lo: number, hi: number, measureCm: () => number, target: number): number {
    let a = clamp(f[key], lo, hi);
    f[key] = a;
    let fa = measureCm() - target;
    const start = Math.abs(fa) / target;
    if (start < 2e-4) return start;
    let below = fa < 0 ? a : lo; // acá mide de menos
    let above = fa < 0 ? hi : a; // acá mide de más
    let best = a;
    let bestError = Math.abs(fa);
    let b = (a * target) / (fa + target);
    for (let i = 0; i < 12; i++) {
      if (!(b > below && b < above)) b = 0.5 * (below + above);
      if (b === a) break;
      f[key] = b;
      const fb = measureCm() - target;
      if (Math.abs(fb) < bestError) {
        best = b;
        bestError = Math.abs(fb);
      }
      if (bestError < 2e-4 * target) break;
      if (fb < 0) below = b;
      else above = b;
      const next = fb === fa ? 0.5 * (below + above) : b - (fb * (b - a)) / (fb - fa);
      a = b;
      fa = fb;
      b = next;
    }
    f[key] = best;
    return start;
  }
  // Para calibrar solo se deforman los vértices del anillo que se está midiendo: por eso alcanza con pocos ms.
  const ringCm = (r: Ring) => () => {
    prepare(false);
    apply(r.verts, false);
    return 100 * loopLength(P, r);
  };
  // La cinta del pecho, como se mide de verdad: apoyada en lo que sobresale (el busto, los pectorales, los omóplatos),
  // sin meterse entre los pechos. Un anillo de aristas sí se metía y con más busto el contorno crecía de más.
  const chestCm = () => {
    prepare(false);
    apply(T.chestV, false);
    return 100 * hullPerimeterAtY(P, T.tri, T.chestT, KY[K.chest]!);
  };
  const yBack = () => phi(T.yDelt);
  // La espalda se mide como de verdad, con los brazos al costado (el ángulo de la plantilla: calibrate lo deja ahí y
  // prepare(false) no lo cambia). La figura abre el brazo después, lo justo para no atravesar la cadera: si se midiera
  // así, en una mujer pesada con el brazo abierto 34° el deltoides se iba afuera, el calibrador achicaba los hombros a
  // la mitad y quedaba un escalón de 3,7 cm con el trapecio a 46°.
  const backCm = () => {
    prepare(false);
    apply(T.bandV, false);
    return 100 * hullPerimeterAtY(P, T.tri, T.bandT, yBack());
  };

  let lockTheta = T.thetaT;

  function deform(mIn: BodyMeasures, shapeIn?: BodyShape | null): MannequinBounds {
    // La proyección vive acá y solo acá: lo que se dibuja es lo mismo que dicen los avisos debajo de cada medida.
    const { draw: m } = plausibleBody(sex, mIn);
    setShape(shapeIn);
    armLock = null;
    if (shaped) {
      // La pose del brazo sale del mismo cuerpo sin forma (ver prepare): se calibra una vez sin forma por cada juego de
      // medidas (mover un ajuste de forma no cambia las medidas, así que casi siempre ya está).
      const key = MEASURE_KEYS.map((k) => m[k]).join();
      if (key !== lockKey) {
        setShape(null);
        calibrate(m);
        prepare();
        lockKey = key;
        lockTheta = st.theta;
        setShape(shapeIn);
      }
      armLock = lockTheta;
    }
    calibrate(m);
    if (LM[2] || LF[2]) {
      // El calibrador sigue el anillo de la plantilla; con forma en el brazo ese anillo deja de ser plano y el corte con
      // el que se mide el brazo da algo distinto (hasta 0,5 % con -2): un paso más, contra el corte.
      prepare();
      apply(T.armBand, false);
      const got = armCm(T.armBandT);
      if (got > 0) f.arm *= m.arm / got;
    }
    prepare();
    D.fill(1);
    apply(null, true);
    // Un cuerpo con mucha grasa no conserva el relieve de atleta (venas, estrías del músculo) en brazos y piernas: el
    // detalle fino baja con la grasa que dan las medidas, además de con los ajustes de grasa por zona.
    const smooth = 0.6 * st.fatBody;
    for (let v = 0; v < nu; v++) D[v] = D[v]! * T.CR[v]! * (1 - smooth * T.DW[v]!);
    // Normales de la malla deformada, sobre los vértices únicos (así las costuras de UV no se ven); los duplicados copian.
    vertexNormals(P, T.tri, nu, N);
    for (let k = 0; k < T.dup.length; k++) {
      const o = 3 * (nu + k);
      const s = 3 * T.dup[k]!;
      P[o] = P[s]!;
      P[o + 1] = P[s + 1]!;
      P[o + 2] = P[s + 2]!;
      N[o] = N[s]!;
      N[o + 1] = N[s + 1]!;
      N[o + 2] = N[s + 2]!;
      D[nu + k] = D[T.dup[k]!]!;
    }
    orientTangents();
    return measureBounds();
  }

  // La tangente de la plantilla, girada con el brazo y apoyada sobre la normal nueva (Gram-Schmidt). Va por vértice
  // para dibujar: los duplicados de costura tienen otra UV y otra tangente.
  function orientTangents() {
    const T0 = T.tangent;
    const { SGN, dup } = T;
    for (let v = 0; v < nv; v++) {
      const u = v < nu ? v : dup[v - nu]!;
      const o = 4 * v;
      const g = 3 * u;
      let tx = T0[o]!;
      let ty = T0[o + 1]!;
      const tz = T0[o + 2]!;
      const a = RA[u]!;
      if (a !== 0) {
        // El giro es del lado de x >= 0: del otro lado, el mismo giro espejado.
        const c = Math.cos(a);
        const s = Math.sin(a) * SGN[u]!;
        const x = c * tx - s * ty;
        ty = s * tx + c * ty;
        tx = x;
      }
      const nx = N[g]!;
      const ny = N[g + 1]!;
      const nz = N[g + 2]!;
      const d = tx * nx + ty * ny + tz * nz;
      const x = tx - d * nx;
      const y = ty - d * ny;
      const z = tz - d * nz;
      const l = Math.sqrt(x * x + y * y + z * z);
      // Tangente paralela a la normal (no pasa en una piel lisa): cualquiera perpendicular, para no dar NaN.
      if (l > 1e-6) {
        TG[o] = x / l;
        TG[o + 1] = y / l;
        TG[o + 2] = z / l;
      } else {
        const k = Math.sqrt(nx * nx + nz * nz) || 1;
        TG[o] = nz / k;
        TG[o + 1] = 0;
        TG[o + 2] = -nx / k;
      }
      TG[o + 3] = T0[o + 3]!;
    }
  }

  // Lo que no se mide en el cuerpo por defecto: el punto de partida de los cocientes de ANSUR (ver calibrate).
  const d0 = BODY_DEFAULTS[sex];
  // Factor del cuello del cuerpo por defecto, por unidad de escala de la altura (ver prepare: la base del trapecio).
  const neckRef = d0.neck / (100 * T.rings.neck.len0) / (d0.height / 100 / T.H);
  const frameRef = FRAME_AT_DEFAULTS[sex];
  const backModel = ANSUR[sex].conditional['shoulder~chest+stature'];
  const rho0 = d0.back / ansurPredict(backModel, { chest: d0.chest, stature: d0.height });
  const x0 = {
    stature: d0.height,
    weight: d0.weight,
    chest: d0.chest,
    waist: d0.waist,
    neck: d0.neck,
    shoulder: d0.back,
  };
  const legs0 = (() => {
    const cm = LEGS_AT_DEFAULTS[sex];
    const R = T.rings;
    // Con la altura por defecto todas las escalas por tramo valen lo mismo: la de la altura.
    const s0 = d0.height / 100 / T.H;
    const thigh = cm.thigh / (100 * R.thigh.len0);
    const calf = cm.calf / (100 * R.calf.len0);
    // La rodilla, entre el hueso y lo que la rodea: con menos, un cuerpo pesado quedaba con una cintura de avispa
    // arriba de la rodilla. El tobillo y la muñeca, el hueso.
    return {
      hip: cm.hip / (100 * R.hip.len0),
      thigh,
      calf,
      knee: 0.4 * s0 + 0.3 * (calf + thigh),
      ankle: s0,
      wrist: s0,
    };
  })();

  // Proporciones por tramo con ANSUR II: cada largo crece con la estatura a su propio exponente (pierna 1,21–1,23,
  // brazo 1,06–1,11, mano y pie 0,89–0,92, cabeza ~0,3), en proporción a su largo con la altura por defecto, que
  // conserva las de la plantilla. Fuera de 145–205 cm (donde ANSUR ya no tiene datos) se toman las de la punta y se
  // escala parejo. El tronco es lo que queda: la coronilla cae justo en la altura.
  function setHeight(cm: number) {
    const L = ANSUR[sex].lengthByStature;
    const [lo, hi] = ANSUR.guards.statureEvalCm;
    const hc = clamp(cm, lo, hi);
    const r = hc / d0.height;
    const s = cm / 100 / T.H;
    const len = (u: { readonly a: number; readonly b: { readonly stature: number } }) =>
      (s * ansurPredict(u, { stature: hc })) / ansurPredict(u, { stature: d0.height }) / r;
    st.s = s;
    // Anchos de hueso que no se miden: exponente 0,5.
    st.sb = s / Math.sqrt(r);
    st.sArm = len(L.armToWrist);
    st.sHand = len(L.hand);
    st.sFoot = len(L.foot);
    // La cabeza escala pareja: ANSUR da 0,36–0,39 para su alto y 0,25–0,28 para su contorno; el promedio erra < 3 %.
    st.sHead = Math.sqrt(len(L.headHeight) * len(L.headCirc));
    const n = VS.length;
    VY[1] = st.sFoot * PB[1]!;
    VY[2] = len(L.leg) * PB[2]!;
    VY[n] = cm / 100;
    VY[n - 1] = VY[n]! - st.sHead * (PB[n]! - PB[n - 1]!);
    // Cuello (del mentón a la horquilla del esternón) = coronilla→horquilla de ANSUR − la cabeza dibujada, con su escala
    // (contra la de la altura por defecto) acotada como recomienda ANSUR: afuera de eso es extrapolación pura.
    const [n0, n1] = ANSUR.guards.neckScale;
    const neck0 = PB[n - 1]! - PB[n - 2]!;
    const neck = len(L.vertexSuprasternale) * (PB[n]! - PB[n - 2]!) - (VY[n]! - VY[n - 1]!);
    const sNeck = (s * clamp((neck / (s * neck0)) * r, n0, n1)) / r;
    VY[n - 2] = VY[n - 1]! - sNeck * neck0;
    for (let k = 0; k < n; k++) VS[k] = (VY[k + 1]! - VY[k]!) / (PB[k + 1]! - PB[k]!);
    for (let k = 0; k < nk; k++) KY[k] = phi(T.knotY[k]!);
    st.Jy = phi(T.J[1]);
  }

  // Resuelve los factores libres para que la malla mida lo pedido (m ya es lo dibujado: su peso es el de la figura).
  function calibrate(m: BodyMeasures) {
    const R = T.rings;
    setHeight(m.height);
    // El ángulo del brazo arranca siempre del de la plantilla: prepare(false) no lo recalcula (ver prepare).
    st.theta = T.thetaT;
    st.dTheta = 0;
    st.sinD = 0;
    st.cosD = 1;
    // El busto también sale de las medidas: un pecho más grande que el tórax es sobre todo más busto. Sin esto, con
    // pecho 112 el contorno se lo llevaban las costillas (un tórax de barril con el busto chico y caído). Va por el
    // patrón de "Busto", que conserva el contorno medido.
    st.bustAuto = T.female ? bustFromMeasures(m) : 0;
    // El reparto de la panza usa el peso que dan los contornos, con el cuello del cuerpo por defecto: el peso cargado no
    // la corre y el cuello (un tubo aparte) tampoco. El hueso de los hombros sí usa el peso de la figura, como lo ajustó
    // ANSUR (con el de los contornos, una persona alta quedaba con el hueso angosto y un escalón en el hombro).
    const wc = contourWeight(sex, { ...m, neck: d0.neck }) / contourWeight(sex, d0);
    // Espalda sobre la que espera ANSUR para ese pecho y esa altura, relativa a la del cuerpo por defecto (ver prepare).
    st.rho = m.back / ansurPredict(backModel, { chest: m.chest, stature: m.height }) / rho0;
    // Ancho del hueso de los hombros (biacromial) con ANSUR y todas las medidas, sobre el del cuerpo por defecto y el
    // de la escala de la altura: la espalda lo mueve casi en proporción (0,97 / 1,01) y el resto apenas. El cuello va
    // en el del cuerpo por defecto: su efecto es mínimo (−0,02) y el cuello no tiene que mover los hombros.
    const bia = ANSUR[sex].conditional['biacromial~all6'];
    st.bone = clamp(
      ((ansurPredict(bia, {
        stature: m.height,
        weight: m.weight,
        chest: m.chest,
        waist: m.waist,
        neck: d0.neck,
        shoulder: m.back,
      }) /
        ansurPredict(bia, x0)) *
        d0.height) /
        m.height,
      // Más allá de esto la espalda ya está fuera de lo que la figura dibuja (plausibleBody la acota antes).
      0.7,
      1.5,
    );
    // Lo que no se mide sale de ANSUR II con la altura y el peso solos (el modelo simple), en proporción al cuerpo por
    // defecto, que no cambia. Con los modelos que usan también los contornos, el pecho, el cuello o la espalda movían las
    // piernas (con el peso fijo, más pecho es menos pierna) hasta 30 %; así los contornos llegan a las piernas solo por
    // el peso, que la banda de plausibilidad tiene cerca del que ellos dan.
    const U = ANSUR[sex].unmeasured;
    const ratio = (u: { readonly a: number; readonly b: { stature: number; weight: number } }, weight = m.weight) =>
      ansurPredict(u, { stature: m.height, weight }) / ansurPredict(u, { stature: d0.height, weight: d0.weight });
    // La cadera no se aleja de la panza medida: si no, la panza de la plantilla cuelga como un delantal sobre la pelvis.
    // El piso es la cintura sobre la cadera más alta de ANSUR II (1,22 hombre / 1,10 mujer), en cm: antes era 0,8 veces
    // el factor de la panza, que en la mujer daba una cadera de 1,16 veces la panza (ninguna mujer real) y una panza de
    // 107 cm con 60 kg dibujaba 142 de cadera. El muslo no se toca (antes se achicaba con más peso).
    const fw = m.waist / (100 * R.waist.len0);
    const hipFloor = m.waist / HIP_WAIST_MAX[sex] / (100 * R.hip.len0);
    const hipAt = (weight: number) => clamp(legs0.hip * ratio(U.buttock.simple, weight), hipFloor, 1.4 * fw);
    st.hip = hipAt(m.weight);
    // La cadera con la que se reparte la panza (ver prepare), con el peso de los contornos: si no, con la panza quieta
    // el peso la corría 2 cm hacia adelante o hacia atrás. En el cuerpo por defecto es la misma.
    st.hipLean = hipAt(wc * d0.weight);
    st.thigh = legs0.thigh * ratio(U.thigh.simple);
    st.calf = legs0.calf * ratio(U.calf.simple);
    st.knee = legs0.knee * ratio(U.lower_thigh.simple);
    st.ankle = legs0.ankle * ratio(U.ankle.simple);
    st.wrist = legs0.wrist * ratio(U.wrist.simple);
    // Forma del cuerpo, leída de las medidas (no de los factores que se están resolviendo): pecho y cintura relativos al cuerpo por defecto.
    const hk = d0.height / m.height;
    const chestRel = (m.chest / d0.chest) * hk;
    const waistRel = (m.waist / d0.waist) * hk;
    st.lean = clamp((chestRel - waistRel - 0.03) / 0.2, 0, 1);
    // Cintura sobre altura: 0,5 es lo saludable, de 0,62 en adelante es mucha grasa abdominal.
    st.fatBody = clamp((m.waist / m.height - 0.5) / 0.12, 0, 1);
    // El perfil redondo de la panza (ver prepare) entra desde 0,72 de panza sobre altura (126 cm de panza con 175 de
    // altura, donde los nudos ya armaban la carpa) y manda del todo desde 0,85.
    st.belly = smoothstep(0.72, 0.85, m.waist / m.height);
    st.soft = clamp(2.2 * (waistRel - 1.04), 0, 1) - 0.4 * st.lean;
    // Punto de partida: proporción directa; después se corrige midiendo. Los hombros arrancan siempre de 1 (y no del
    // resultado anterior) para que las mismas medidas den siempre exactamente el mismo cuerpo.
    f.neck = m.neck / (100 * R.neck.len0);
    f.chest = m.chest / (100 * T.chest0);
    f.waist = m.waist / (100 * R.waist.len0);
    f.arm = m.arm / (100 * R.arm.len0);
    f.sh = 1;
    // Cada medida mueve un poco a las vecinas (el factor de un nudo se promedia con los de al lado), así que se
    // repasa hasta que una pasada entera arranca ya ajustada: al menos 4 pasadas y a lo sumo 8.
    // El orden importa: la espalda va antes que los contornos; resolviendo después cuello, cintura y pecho, esos quedan
    // exactos y lo que quede de error se lo lleva la espalda, que tolera el doble.
    let before = Infinity;
    for (let sweep = 0; sweep < 8; sweep++) {
      const worst = Math.max(
        solve('arm', 0.4, 3, ringCm(R.arm), m.arm),
        // Lo blando de los hombros, de un quinto al triple de la plantilla: alcanza para toda la banda dibujable.
        solve('sh', 0.2, 3, backCm, m.back),
        solve('neck', 0.4, 2.6, ringCm(R.neck), m.neck),
        solve('waist', 0.4, 3.2, ringCm(R.waist), m.waist),
        solve('chest', 0.4, 2.6, chestCm, m.chest),
      );
      // Si una pasada no mejora a la anterior (medidas contradictorias: algún factor llegó a su tope), no se sigue.
      if (sweep >= 3 && (worst < 5e-4 || worst > 0.999 * before)) break;
      before = worst;
    }
  }

  function measureBounds(): MannequinBounds {
    let yMin = Infinity;
    let yMax = -Infinity;
    let xMax = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i < 3 * nu; i += 3) {
      const ax = Math.abs(P[i]!);
      const y = P[i + 1]!;
      const z = P[i + 2]!;
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
      if (ax > xMax) xMax = ax;
      if (z < zMin) zMin = z;
      if (z > zMax) zMax = z;
    }
    bounds.yMin = yMin;
    bounds.yMax = yMax;
    bounds.xMax = xMax;
    bounds.zMin = zMin;
    bounds.zMax = zMax;
    return bounds;
  }

  // Perímetro del brazo: corte perpendicular al brazo a la altura del bíceps, sobre la malla tal como está (o solo
  // sobre los triángulos de alrededor del bíceps, si es lo único que se deformó).
  function armCm(tris: Int32Array | null = null): number {
    const sinT = Math.sin(st.theta);
    const cosT = Math.cos(st.theta);
    const tb = st.sArm * T.tBiceps;
    const c1 = st.sArm * T.armC1(T.tBiceps);
    const bx = st.Jx + tb * sinT + c1 * cosT;
    const by = st.Jy - tb * cosT + c1 * sinT;
    const armLp = pickLoop(P, sliceLoops(P, T.tri, tris, bx, by, st.Jz, sinT, -cosT, 0), bx, by, st.Jz);
    return armLp ? 100 * loopLength(P, armLp) : 0;
  }

  // La espalda de la malla con los brazos al costado (ver backCm): la franja de los hombros se vuelve a deformar con el
  // ángulo de la plantilla, se corta con un plano y se deja como estaba.
  function backAtRest(): number {
    const { theta, dTheta, sinD, cosD } = st;
    st.theta = T.thetaT;
    st.dTheta = 0;
    st.sinD = 0;
    st.cosD = 1;
    apply(T.bandV, false);
    const cm = 100 * hullPerimeterAtY(P, T.tri, T.bandT, yBack());
    Object.assign(st, { theta, dTheta, sinD, cosD });
    apply(T.bandV, false);
    return cm;
  }

  function measure(): MannequinMeasured {
    const cut = (k: number) => {
      const lp = pickLoop(P, sliceLoops(P, T.tri, null, 0, KY[k]!, 0, 0, 1, 0), 0, KY[k]!, 0);
      return lp ? 100 * loopLength(P, lp) : 0;
    };
    return {
      height: 100 * (bounds.yMax - bounds.yMin),
      neck: cut(K.neck),
      chest: 100 * hullPerimeterAtY(P, T.tri, T.chestT, KY[K.chest]!),
      waist: cut(K.waist),
      arm: armCm(),
      back: backAtRest(),
    };
  }

  const body: Mannequin = {
    sex,
    template: T,
    positions: P,
    normals: N,
    tangents: TG,
    detail: D,
    bounds,
    deform,
    measure,
  };
  deform(measures ?? BODY_DEFAULTS[sex], shape);
  return body;
}
