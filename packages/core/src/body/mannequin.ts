// Maniquí humano paramétrico para "Mi progreso". Sin DOM y sin three: solo números y arrays tipados.
//
// 1) Una vez por sexo, getMannequinTemplate() esculpe el cuerpo como campo de distancias (mannequin-sdf.ts), lo
//    convierte en malla (mannequin-mesh.ts: cuerpo a 9 mm, cabeza a 3,6 mm con los rasgos de la cara partidos hasta
//    0,45 mm, manos a 4,2 mm y pies a 5 mm; menos de 110.000 triángulos) y guarda por vértice a qué región pertenece,
//    su normal exacta, su relieve muscular y su oclusión ambiental. Tarda unos 700 ms en una PC y queda en caché.
// 2) En vivo, createMannequin().deform(medidas) deforma esa malla por regiones (4-6 ms) y resuelve cada factor
//    para que el perímetro MEDIDO sobre la malla coincida con lo pedido. Escribe siempre sobre los mismos buffers.
// 3) measure() vuelve a cortar la malla final con planos, sin usar nada del calibrador: es la medida "honesta".
// La forma por zona (músculo y grasa, mannequin-shape.ts) entra en el paso 2: corre la superficie antes de escalar, así
// que el calibrador resuelve los perímetros con la forma ya puesta.
//
// Unidades internas: metros. Medidas de entrada y salida: cm y kg. Eje Y hacia arriba, el cuerpo mira a +Z.
// Sobre los `!` de los accesos a arrays, ver la nota al principio de mannequin-sdf.ts.
import {
  BODY_DEFAULTS,
  BODY_LIMITS,
  BODY_SHAPE_MAX,
  BODY_SHAPE_MIN,
  BODY_ZONES,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '../schemas/body';
import {
  CELL,
  FOOT_CELL,
  HAND_CELL,
  hullPerimeterAtY,
  loopLength,
  meshBody,
  meshFoot,
  meshHand,
  meshHead,
  pickLoop,
  relaxOnSurface,
  signedVolume,
  sliceLoops,
  splineWeights,
  type Loop,
  type Mesh,
  type SplineWeights,
} from './mannequin-mesh';
import { LEVELS, clamp, lut, makeSdf, makeSpec, mix, smoothstep, type Spec } from './mannequin-sdf';
import { SHAPE_ZONES, buildShapeFields, shapePatterns, type ShapeData } from './mannequin-shape';

type MeasureKey = keyof BodyMeasures;
const MEASURE_KEYS = Object.keys(BODY_LIMITS) as MeasureKey[];

/** Lo que se puede medir sobre la malla (el peso no es una medida de la figura). */
export type MannequinMeasured = Record<Exclude<MeasureKey, 'weight'>, number>;
/** Caja del cuerpo deformado, en metros. El cuerpo es simétrico en x y apoya en y = 0. */
export type MannequinBounds = { yMin: number; yMax: number; xMax: number; zMin: number; zMax: number };

// A lo largo del brazo (m, hombre): deltoides, deltoides, bíceps, codo, antebrazo, muñeca, mano.
const ARM_KNOTS = [-0.1, 0.03, 0.155, 0.3, 0.37, 0.565, 0.85];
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

/** Anillo de medición: un lazo de aristas de la plantilla que se sigue midiendo después de deformar. */
type Ring = Loop & { verts: Int32Array; len0: number };
type RingKey = 'neck' | 'chest' | 'waist' | 'hip' | 'thigh' | 'calf' | 'arm';

export type MannequinTemplate = {
  sex: BodySex;
  vertexCount: number;
  triangleCount: number;
  /** Triángulos, compartidos por todos los cuerpos de este sexo. */
  index: Uint32Array;
  /** Oclusión ambiental horneada: un gris por vértice (RGB, 0-255). Pliegues, axilas y entre dedos quedan más oscuros. */
  occlusion: Uint8Array;
  /** Avisos del autochequeo; vacío = la plantilla salió bien. */
  checks: string[];
  buildMs: number;
  volumeL: number;

  // --- Datos internos de la deformación (no son parte del contrato) ---
  sp: Spec;
  H: number;
  yMin: number;
  yMax: number;
  knotY: Float64Array;
  /** 1 / alto de cada tramo entre nudos. */
  IH: Float64Array;
  armKnotT: Float64Array;
  yDelt: number;
  /** Lado (-1, 0 en el plano de simetría, 1) y posición de plantilla con x en positivo. */
  SGN: Float32Array;
  X: Float32Array;
  Y: Float32Array;
  Z: Float32Array;
  /** Tramo de altura, pesos de interpolación entre nudos, sus derivadas y avance lineal dentro del tramo. */
  SEG: Uint8Array;
  CW: Float32Array;
  CDW: Float32Array;
  WL: Float32Array;
  /** Centro de escalado por vértice (y su derivada con la altura). */
  XC: Float32Array;
  ZC: Float32Array;
  XCD: Float32Array;
  ZCD: Float32Array;
  /** Margen mínimo entre los muslos. */
  MCL: Float32Array;
  /** Peso "brazo": 1 = se mueve con el brazo, 0 = con el tronco. */
  WA: Float32Array;
  /** Coordenadas en el marco del brazo: a lo largo, hacia afuera, hacia adelante; y la curva del antebrazo. */
  AT: Float32Array;
  A1: Float32Array;
  A2: Float32Array;
  AC2: Float32Array;
  AC2D: Float32Array;
  ASEG: Uint8Array;
  AW: Float32Array;
  ADW: Float32Array;
  /** Normal exacta de la plantilla y gradiente del peso "brazo". */
  N0: Float32Array;
  GW: Float32Array;
  /** Relieve muscular: cuánto sobresale de la superficie "sin músculo" y la normal de esa superficie lisa. */
  RL: Float32Array;
  NS: Float32Array;
  sT: number;
  cT: number;
  /** Medio ancho del cuerpo sin brazos, por altura. */
  hw: Float32Array;
  /** Patrones de músculo y grasa por zona (ver mannequin-shape.ts). */
  shape: ShapeData;
  rings: Record<RingKey, Ring>;
  /** Franja de hombros: vértices y triángulos que pueden cruzar la altura de los deltoides (para medir "espalda"). */
  bandV: Int32Array;
  bandT: Int32Array;
  /** Vértices y triángulos del brazo alrededor del bíceps: alcanza con esos para cortar el perímetro del brazo. */
  armBand: Int32Array;
  armBandT: Int32Array;
  jW: SplineWeights;
  jZc: number;
  xcAt: (y: number) => number;
  armR: (t: number) => number;
  /** Puntos del brazo que no pueden atravesar el cuerpo: [distancia al hombro, holgura (m)]. */
  armProbes: readonly (readonly [number, number])[];
  /** Cuánto corren en promedio, alrededor del bíceps, un nivel de músculo y uno de grasa del brazo (m). */
  armMeanShape: readonly [number, number];
  zones: Map<MannequinZoneKey, Float32Array>;
};

const HWN = 160;
// Oclusión delante de la cara: [distancia de la muestra (m de cabeza de hombre), peso (1/m)], de a pares.
const FACE_AO = [0.0015, 230, 0.003, 220, 0.0055, 160] as const;
const templates: Partial<Record<BodySex, MannequinTemplate>> = {};

const loading: Partial<Record<BodySex, Promise<MannequinTemplate>>> = {};
// Cualquier valor que no sea 'female' se trata como 'male', igual en todas las entradas (un sexo viejo o nulo en
// tiempo de ejecución no puede dejar a nadie esperando una plantilla que nunca llega).
const sexKey = (sex: BodySex): BodySex => (sex === 'female' ? 'female' : 'male');

/** true si la plantilla de ese sexo ya está armada: pedirla no bloquea. */
export const hasMannequinTemplate = (sex: BodySex): boolean => templates[sexKey(sex)] !== undefined;

/** Plantilla del sexo pedido. La primera vez la arma de un tirón (~700 ms, bloquea); después sale de la caché. */
export function getMannequinTemplate(sex: BodySex): MannequinTemplate {
  const key = sexKey(sex);
  const cached = templates[key];
  if (cached) return cached;
  const steps = buildTemplate(key);
  for (;;) {
    const step = steps.next();
    if (step.done) return (templates[key] = step.value);
  }
}

/**
 * Igual que getMannequinTemplate, pero arma la plantilla en tandas cortas y entre una y otra le devuelve el hilo al
 * navegador: tarda lo mismo, pero la pantalla sigue respondiendo a los toques (en un celular lento el armado de un
 * tirón la congelaba varios segundos). Sin workers: el CSP de las apps no los contempla.
 */
export function loadMannequinTemplate(sex: BodySex): Promise<MannequinTemplate> {
  const key = sexKey(sex);
  const cached = templates[key];
  if (cached) return Promise.resolve(cached);
  return (loading[key] ??= (async () => {
    const pause = makePause();
    try {
      const steps = buildTemplate(key);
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
 * de unas pocas llamadas seguidas, y con decenas de tandas eso sumaba un tercio del armado sin hacer nada. Igual es una
 * tarea nueva: el navegador atiende toques y dibuja entre una y otra.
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

// Generador: cada `yield` es un punto donde loadMannequinTemplate puede soltar el hilo.
function* buildTemplate(sex: BodySex): Generator<void, MannequinTemplate> {
  const t0 = performance.now();
  const sp = makeSpec(sex);
  const S = makeSdf(sp);
  const out = S.out;
  const sdf = (x: number, y: number, z: number) => S.sdf(x, y, z, 0);
  const sdfBody = (x: number, y: number, z: number) => S.sdf(x, y, z, 1);
  const sdfHand = (x: number, y: number, z: number) => S.sdf(x, y, z, 2);
  const sdfSoft = (x: number, y: number, z: number) => S.sdf(x, y, z, 3);
  const sdfHead = (x: number, y: number, z: number) => S.sdf(x, y, z, 4);
  const sdfFoot = (x: number, y: number, z: number) => S.sdf(x, y, z, 5);
  const H = sp.H;
  const L = LEVELS;

  // Piezas, cada una en su grilla: cuerpo a 9 mm, cabeza a 3,6-7,5 mm (con los rasgos partidos más fino), mano derecha
  // a 4,2 mm y pie a 5 mm (y su espejo).
  // Se solapan unos milímetros en muñecas, cuello y tobillos: la tapa de cada una queda escondida dentro de la otra.
  const parts: { m: Mesh; mirror: boolean }[] = [];
  const bodyM = yield* meshBody(sp, sdfBody);
  const nvBody = bodyM.pos.length / 3;
  yield;
  yield* relaxOnSurface(bodyM.pos, bodyM.index, sdfBody, CELL, 2);
  parts.push({ m: bodyM, mirror: false });
  yield;
  const headM = yield* meshHead(sp, sdfHead); // ya emparejada (ver meshHead)
  parts.push({ m: headM, mirror: false });
  yield;
  const handM = yield* meshHand(sp, sdfHand, S.czAt);
  yield* relaxOnSurface(handM.pos, handM.index, sdfHand, HAND_CELL, 2);
  parts.push({ m: handM, mirror: true });
  yield;
  const footM = yield* meshFoot(sp, sdfFoot);
  yield* relaxOnSurface(footM.pos, footM.index, sdfFoot, FOOT_CELL, 2);
  parts.push({ m: footM, mirror: true });
  yield;
  let nv = 0;
  let ni = 0;
  for (const { m, mirror } of parts) {
    nv += (m.pos.length / 3) * (mirror ? 2 : 1);
    ni += m.index.length * (mirror ? 2 : 1);
  }
  const P0 = new Float32Array(nv * 3);
  const index = new Uint32Array(ni);
  {
    let vo = 0;
    let io = 0;
    for (const { m, mirror } of parts) {
      const flip = signedVolume(m.pos, m.index) < 0; // la mano se malla en un marco girado: puede salir al revés
      const n = m.pos.length / 3;
      for (let copy = 0; copy < (mirror ? 2 : 1); copy++) {
        P0.set(m.pos, 3 * vo);
        if (copy) for (let v = vo; v < vo + n; v++) P0[3 * v] = -P0[3 * v]!;
        const swap = flip !== (copy === 1); // el espejo invierte el sentido de las caras
        for (let i = 0; i < m.index.length; i += 3) {
          index[io + i] = vo + m.index[i]!;
          index[io + i + 1] = vo + m.index[i + (swap ? 2 : 1)]!;
          index[io + i + 2] = vo + m.index[i + (swap ? 1 : 2)]!;
        }
        vo += n;
        io += m.index.length;
        yield;
      }
    }
  }

  // 1) Peso "brazo" de cada vértice: 1 = se mueve con el brazo, 0 = con el tronco, suave en el hombro.
  // Corrido hacia el brazo: el costado del pecho queda 100 % tronco. Arriba del hombro la transición es más ancha: al
  // bajar el brazo, una corta plegaba la piel y dejaba una raya de luz horizontal sobre el hombro, como una costura.
  const weightAt = (x: number, y: number, z: number) => {
    sdf(x, y, z);
    const top = smoothstep(sp.J[1] - 0.02, sp.J[1] + 0.04, y);
    return smoothstep(-0.011 - 0.025 * top, 0.029 + 0.035 * top, out.rest - out.arm);
  };
  const WA = new Float32Array(nv);
  let yMin = Infinity;
  let yMax = -Infinity;
  // La cabeza, por encima del alcance del brazo, es 100 % tronco: se ahorra evaluar el campo en sus miles de vértices.
  const headEnd = nvBody + headM.pos.length / 3;
  for (let v = 0; v < nv; v++) {
    const y = P0[3 * v + 1]!;
    WA[v] = v >= nvBody && v < headEnd && y > sp.J[1] + 0.15 ? 0 : weightAt(Math.abs(P0[3 * v]!), y, P0[3 * v + 2]!);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if ((v & 4095) === 4095) yield;
  }

  // 2) Nudos de la deformación (alturas donde se fija un factor de escala).
  const knotY = Float64Array.of(
    yMin,
    L.ankle * H,
    L.calf * H,
    L.knee * H,
    L.thigh * H,
    L.crotch * H,
    L.hip * H,
    L.lowBelly * H,
    L.waist * H,
    L.underbust * H,
    L.chest * H,
    L.armpit * H,
    L.shoulder * H,
    L.shoulderTop * H,
    L.trap * H,
    L.neck * H,
    L.neckTop * H,
    L.jaw * H,
    yMax,
  );
  const armKnotT = Float64Array.from(ARM_KNOTS, (t) => t * (sp.female ? 0.93 : 1));
  const yCrotch = L.crotch * H;
  const yKnee = L.knee * H;
  const legCx = (y: number) => lut(sp.leg.cx, sp.leg.s0, sp.leg.inv, y);
  const legCz = (y: number) => lut(sp.leg.cz, sp.leg.s0, sp.leg.inv, y);
  const torsoCz = (y: number) => lut(sp.torso.cz, sp.torso.s0, sp.torso.inv, y);
  // Centro de escalado: en el tronco es el eje del cuerpo; en la pierna va pasando al eje de la pierna.
  const xcAt = (y: number) => legCx(y) * (1 - smoothstep(yKnee + 0.03, yCrotch, y));
  const zcAt = (y: number) => {
    const up = y <= sp.torso.s1 ? torsoCz(y) : mix(torsoCz(sp.torso.s1), -0.008, smoothstep(sp.torso.s1, L.jaw * H, y));
    return mix(legCz(y), up, smoothstep(yCrotch - 0.03, yCrotch + 0.03, y));
  };

  const SGN = new Float32Array(nv);
  const X = new Float32Array(nv);
  const Y = new Float32Array(nv);
  const Z = new Float32Array(nv);
  const SEG = new Uint8Array(nv);
  const CW = new Float32Array(nv * 4);
  const CDW = new Float32Array(nv * 4);
  const WL = new Float32Array(nv);
  const XC = new Float32Array(nv);
  const ZC = new Float32Array(nv);
  const XCD = new Float32Array(nv);
  const ZCD = new Float32Array(nv);
  const MCL = new Float32Array(nv);
  const AT = new Float32Array(nv);
  const A1 = new Float32Array(nv);
  const A2 = new Float32Array(nv);
  const AC2 = new Float32Array(nv);
  const AC2D = new Float32Array(nv);
  const ASEG = new Uint8Array(nv);
  const AW = new Float32Array(nv * 4);
  const ADW = new Float32Array(nv * 4);
  const N0 = new Float32Array(nv * 3);
  const GW = new Float32Array(nv * 3);
  const RL = new Float32Array(nv);
  const NS = new Float32Array(nv * 3);
  const AO = new Uint8Array(nv * 3);
  const [Jx, Jy, Jz] = sp.J;
  const sT = Math.sin(sp.thetaT);
  const cT = Math.cos(sp.thetaT);
  const hw = new Float32Array(HWN);
  const e = 0.001;
  // Desde debajo de la boca hacia arriba (ver la oclusión, más abajo).
  const faceY0 = sp.headO[1] - 0.095 * sp.hs;
  const faceY1 = sp.headO[1] - 0.06 * sp.hs;
  // Gradiente del campo con cuatro muestras en tetraedro: tan preciso como las diferencias centradas (seis muestras)
  // y un tercio más barato; el armado es casi todo evaluar el campo. En el plano de simetría no tiene componente x.
  const tetra = (fn: (x: number, y: number, z: number) => number, ax: number, y: number, z: number, out3: number[]) => {
    const a = fn(ax + e, y - e, z - e);
    const b = fn(Math.abs(ax - e), y - e, z + e);
    const c = fn(Math.abs(ax - e), y + e, z - e);
    const d = fn(ax + e, y + e, z + e);
    out3[0] = a - b - c + d;
    out3[1] = -a - b + c + d;
    out3[2] = -a + b - c + d;
  };
  const g3 = [0, 0, 0];
  const grad = (
    fn: (x: number, y: number, z: number) => number,
    ax: number,
    y: number,
    z: number,
    onPlane: boolean,
    o: number,
    arr: Float32Array,
  ) => {
    // En el plano de simetría el tetraedro muestrea todo en x = e (|x - e| = e): la normal salía corrida 1 mm. Ahí,
    // diferencias centradas en x = 0.
    if (onPlane) {
      g3[1] = 2 * (fn(0, y + e, z) - fn(0, y - e, z));
      g3[2] = 2 * (fn(0, y, z + e) - fn(0, y, z - e));
    } else tetra(fn, ax, y, z, g3);
    const gx = onPlane ? 0 : g3[0]!;
    const gl = Math.sqrt(gx * gx + g3[1]! * g3[1]! + g3[2]! * g3[2]!) || 1;
    arr[o] = gx / gl;
    arr[o + 1] = g3[1]! / gl;
    arr[o + 2] = g3[2]! / gl;
    return gl / (4 * e); // largo del gradiente: 1 en una superficie lisa, otra cosa donde un relieve corre el campo
  };
  for (let v = 0; v < nv; v++) {
    const x = P0[3 * v]!;
    const ax = Math.abs(x);
    const y = P0[3 * v + 1]!;
    const z = P0[3 * v + 2]!;
    const onPlane = ax < 1e-6;
    SGN[v] = onPlane ? 0 : Math.sign(x);
    X[v] = ax;
    Y[v] = y;
    Z[v] = z;
    const w = splineWeights(knotY, y);
    SEG[v] = w[0];
    CW[4 * v] = w[1];
    CW[4 * v + 1] = w[2];
    CW[4 * v + 2] = w[3];
    CW[4 * v + 3] = w[4];
    WL[v] = w[5];
    CDW[4 * v] = w[6];
    CDW[4 * v + 1] = w[7];
    CDW[4 * v + 2] = w[8];
    CDW[4 * v + 3] = w[9];
    XC[v] = xcAt(y);
    ZC[v] = zcAt(y);
    XCD[v] = (xcAt(y + e) - xcAt(y - e)) / (2 * e);
    ZCD[v] = (zcAt(y + e) - zcAt(y - e)) / (2 * e);
    const wa = WA[v]!;
    // Entre los muslos: margen mínimo para que no se crucen al engordar.
    MCL[v] = wa === 0 ? 0.004 * smoothstep(yCrotch, yCrotch - 0.04, y) : 0;
    const qx = ax - Jx;
    const qy = y - Jy;
    const at = qx * sT - qy * cT;
    AT[v] = at;
    A1[v] = qx * cT + qy * sT;
    A2[v] = z - Jz;
    AC2[v] = S.czAt(AT[v]!);
    AC2D[v] = (S.czAt(AT[v]! + e) - S.czAt(AT[v]! - e)) / (2 * e);
    const aw = splineWeights(armKnotT, AT[v]!);
    ASEG[v] = aw[0];
    AW[4 * v] = aw[1];
    AW[4 * v + 1] = aw[2];
    AW[4 * v + 2] = aw[3];
    AW[4 * v + 3] = aw[4];
    ADW[4 * v] = aw[6];
    ADW[4 * v + 1] = aw[7];
    ADW[4 * v + 2] = aw[8];
    ADW[4 * v + 3] = aw[9];
    // Delante de la cara (ver la oclusión, más abajo).
    const hy = (y - sp.headO[1]) / sp.hs;
    const wf =
      smoothstep(0.05, 0.068, (z - sp.headO[2]) / sp.hs) *
      smoothstep(-0.112, -0.098, hy) *
      smoothstep(0.05, 0.036, hy) *
      smoothstep(0.066, 0.052, ax / sp.hs);
    // Normal exacta: gradiente del campo. Así el sombreado queda liso aunque la malla sea gruesa (con muestras a 1 mm:
    // más cerca, las líneas finas de la cara salían punteadas).
    const gm = grad(sdf, ax, y, z, onPlane, 3 * v, N0);
    // El relieve muscular solo está en el cuerpo (cabeza, manos y pies no llevan): ahí ni se mira.
    const rl = wa < 1 && v < nvBody ? sdfSoft(ax, y, z) : 0;
    if (Math.abs(rl) > 2e-5) {
      RL[v] = rl;
      grad(sdfSoft, ax, y, z, onPlane, 3 * v, NS);
    } else {
      NS[3 * v] = N0[3 * v]!;
      NS[3 * v + 1] = N0[3 * v + 1]!;
      NS[3 * v + 2] = N0[3 * v + 2]!;
    }
    if (wa > 0 && wa < 1) {
      tetra(weightAt, ax, y, z, g3);
      GW[3 * v] = g3[0]! / (4 * e);
      GW[3 * v + 1] = g3[1]! / (4 * e);
      GW[3 * v + 2] = g3[2]! / (4 * e);
    }
    // Oclusión: cuánto "techo" tiene el punto mirando hacia afuera (pliegues, axilas, entre dedos y muslos quedan más oscuros).
    // Las uniones suaves del campo subestiman la distancia cerca de ellas: delante de una unión ancha (tronco y muslos)
    // oscurecían una franja donde no hay pliegue, como el borde de un calzoncillo. Se corrige con la pendiente del campo
    // junto a la superficie (1 en una superficie lisa, menos dentro de una unión), con tope para no borrar los pliegues.
    let occ = 0;
    let sca = 1;
    let slope = 1;
    // En la cara, muestras más cortas (de 3 a 35 mm): ven las cuencas, los costados de la nariz y el borde de la ceja
    // como una sombra suave (con las largas no se veían y los ojos quedaban como manchas claras).
    const reachK = 1 - 0.6 * smoothstep(faceY0 - 0.02, faceY0 + 0.01, y);
    for (let i = 0; i < 5; i++) {
      const hh = (0.008 + 0.02 * i) * reachK;
      const s = sdf(Math.abs(ax + N0[3 * v]! * hh), y + N0[3 * v + 1]! * hh, z + N0[3 * v + 2]! * hh);
      if (i === 0) slope = clamp(s / hh, 0.8, 1);
      occ += (hh - s / slope) * sca;
      sca *= 0.8;
    }
    // En la cara, la mitad: con muestras de 8 a 88 mm los rasgos chicos (bajo la nariz, las cuencas, las comisuras)
    // salían como pozos oscuros. Por altura y suave, así no queda raya donde la malla del cuerpo pasa a la de la cabeza.
    let dark = ((6 + 1.5 * smoothstep(faceY0, faceY1, y)) * occ) / reachK;
    // Delante de la cara, muestras cortas (1 a 3,5 mm), que marcan los pliegues nítidos (párpados, boca, aletas), y dos
    // medianas con poco peso, que dejan la cuenca en una penumbra pareja: con las largas la cuenca quedaba dibujada con
    // un aro (como antiparras) y sin ninguna los párpados quedaban más claros que la cara, como ojos abiertos en blanco.
    // Cada muestra se divide por el largo del gradiente: los relieves de la cara estiran el campo y, sin eso, la cara
    // entera se veía gris con los bordes brillando.
    if (wf > 0) {
      // El largo del gradiente, medido a lo largo de la normal y cerca (±0,4 mm): el del tetraedro (±1 mm) se pasaba
      // donde un relieve curva el campo, y bajo la nariz dejaba dos rayitas oscuras a 1,8 mm del medio.
      const nx0 = N0[3 * v]!;
      const ny0 = N0[3 * v + 1]!;
      const nz0 = N0[3 * v + 2]!;
      const gn =
        (sdfHead(Math.abs(ax + nx0 * 4e-4), y + ny0 * 4e-4, z + nz0 * 4e-4) -
          sdfHead(Math.abs(ax - nx0 * 4e-4), y - ny0 * 4e-4, z - nz0 * 4e-4)) /
          8e-4 || gm;
      let c = 0;
      for (let i = 0; i < FACE_AO.length; i += 2) {
        const hh = FACE_AO[i]! * sp.hs;
        const s = sdfHead(Math.abs(ax + nx0 * hh), y + ny0 * hh, z + nz0 * hh) / gn;
        c += ((hh - s) * FACE_AO[i + 1]!) / sp.hs;
      }
      // Bajo la punta y en las aletas, a la mitad: ahí la punta tapa todo y, de frente, quedaban dos manchas oscuras
      // como narinas (en el celular, una sola mancha).
      c *= 1 - 0.5 * smoothstep(1, 0.3, (ax / sp.hs / 0.017) ** 2 + ((hy + 0.039) / 0.008) ** 2);
      dark = dark * (1 - 0.6 * wf) + c * wf;
    }
    const ao = Math.round(255 * clamp(1 - dark, 0.6, 1));
    AO[3 * v] = ao;
    AO[3 * v + 1] = ao;
    AO[3 * v + 2] = ao;
    if (wa < 0.3) {
      const b = clamp(Math.round(((y - yMin) / (yMax - yMin)) * (HWN - 1)), 0, HWN - 1);
      if (ax > hw[b]!) hw[b] = ax;
    }
    if ((v & 511) === 511) yield;
  }
  for (let b = 1; b < HWN; b++) if (hw[b] === 0) hw[b] = hw[b - 1]!;
  const shape = yield* buildShapeFields({
    sp,
    nv,
    nvBody,
    X,
    Y,
    Z,
    WA,
    GW,
    N0,
    hw,
    yMin,
    yMax,
    torsoCz,
    legCx,
    legCz,
    czAt: S.czAt,
  });

  // 3) Anillos de medición sobre la plantilla (el mismo anillo de aristas se sigue después de deformar).
  const ring = (name: string, lp: Loop | null): Ring => {
    if (!lp) throw new Error(`maniquí: no se pudo cortar el anillo ${name}`);
    return { ...lp, verts: Int32Array.from(new Set([...lp.a, ...lp.b])), len0: loopLength(P0, lp) };
  };
  const hRing = (name: string, y: number, cx: number, cz: number) =>
    ring(name, pickLoop(P0, sliceLoops(P0, index, null, 0, y, 0, 0, 1, 0), cx, y, cz));
  const bx = Jx + sp.tBiceps * sT;
  const by = Jy - sp.tBiceps * cT;
  // Cada corte recorre todos los triángulos: se suelta el hilo entre uno y otro.
  const neck = hRing('neck', L.neck * H, 0, -0.02);
  yield;
  const chest = hRing('chest', L.chest * H, 0, 0);
  yield;
  const waist = hRing('waist', L.waist * H, 0, 0);
  yield;
  const hip = hRing('hip', L.hip * H, 0, 0);
  yield;
  const thigh = hRing('thigh', L.thigh * H, legCx(L.thigh * H), 0);
  yield;
  const calf = hRing('calf', L.calf * H, legCx(L.calf * H), 0);
  yield;
  const arm = ring('arm', pickLoop(P0, sliceLoops(P0, index, null, bx, by, Jz, sT, -cT, 0), bx, by, Jz));
  yield;
  const rings: Record<RingKey, Ring> = { neck, chest, waist, hip, thigh, calf, arm };

  // 4) Franja de hombros: vértices y triángulos que pueden cruzar la altura de los deltoides (para medir "espalda").
  const yDelt = Jy - 0.035;
  const inBand = new Uint8Array(nv);
  const bandV: number[] = [];
  for (let v = 0; v < nv; v++) {
    if ((WA[v]! > 0 && AT[v]! < 0.2) || Math.abs(Y[v]! - yDelt) < 0.04) {
      inBand[v] = 1;
      bandV.push(v);
    }
  }
  const bandT: number[] = [];
  for (let t = 0; t < index.length / 3; t++) {
    if (inBand[index[3 * t]!] && inBand[index[3 * t + 1]!] && inBand[index[3 * t + 2]!]) bandT.push(t);
  }

  // El bíceps y el codo sí pueden apoyarse en el costado.
  const armProbes = [
    [sp.tBiceps, -0.03],
    [sp.tElbow, -0.01],
    [0.78 * sp.tWrist, 0],
    [sp.tWrist, 0.004],
    [sp.tWrist + 0.09, 0.004],
  ] as const;

  const inArm = (v: number) => WA[v]! > 0.5 && Math.abs(AT[v]! - sp.tBiceps) < 0.05;
  const armBand = Int32Array.from({ length: nv }, (_, v) => v).filter(inArm);
  const armBandT = Int32Array.from({ length: index.length / 3 }, (_, t) => t).filter(
    (t) => inArm(index[3 * t]!) && inArm(index[3 * t + 1]!) && inArm(index[3 * t + 2]!),
  );

  // Autochequeo: los anillos tienen que ser de la región correcta, si no la calibración miente.
  const checks: string[] = [];
  const triangleCount = index.length / 3;
  if (!rings.arm.verts.every((v) => WA[v]! > 0.999)) checks.push('anillo de brazo con vértices que no son 100 % brazo');
  for (const k of ['neck', 'chest', 'waist', 'hip', 'thigh', 'calf'] as const) {
    if (!rings[k].verts.every((v) => WA[v] === 0)) checks.push(`anillo ${k} toca vértices de brazo`);
  }
  if (triangleCount > 110000) checks.push(`demasiados triángulos: ${triangleCount}`);
  // Cada arista la comparten exactamente dos triángulos: una ranura más fina que la malla (entre pulgar e índice,
  // dentro de la oreja) deja aristas de tres o cuatro, que se ven como pellizcos y dientes en el sombreado.
  const edgeUse = new Map<number, number>();
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[t + k]!;
      const b = index[k === 2 ? t : t + k + 1]!;
      const key = a < b ? a * nv + b : b * nv + a;
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
    }
    if (t % 12000 === 0) yield;
  }
  let badEdges = 0;
  for (const n of edgeUse.values()) if (n !== 2) badEdges++;
  if (badEdges) checks.push(`${badEdges} aristas que no comparten exactamente dos triángulos`);
  if (shape.overflow) checks.push(`${shape.overflow} vértices con forma de más de dos zonas`);
  // Si un cambio de escultura deja el lóbulo casi sin efecto sobre su cinta, ringFix se dispara sin aviso.
  if (!shape.fix.every((v) => Math.abs(v) < 0.008))
    checks.push(`lóbulo de perímetro fuera de rango: ${shape.fix.join(', ')}`);
  const volumeL = signedVolume(P0, index) * 1000;
  if (volumeL <= 0 || signedVolume(bodyM.pos, bodyM.index) <= 0) checks.push('caras orientadas hacia adentro');

  return {
    sex,
    vertexCount: nv,
    triangleCount,
    index,
    occlusion: AO,
    checks,
    buildMs: performance.now() - t0,
    volumeL,
    sp,
    H,
    yMin,
    yMax,
    knotY,
    IH: Float64Array.from(knotY.subarray(0, -1), (y, k) => 1 / (knotY[k + 1]! - y)),
    armKnotT,
    yDelt,
    SGN,
    X,
    Y,
    Z,
    SEG,
    CW,
    CDW,
    WL,
    XC,
    ZC,
    XCD,
    ZCD,
    MCL,
    WA,
    AT,
    A1,
    A2,
    AC2,
    AC2D,
    ASEG,
    AW,
    ADW,
    N0,
    GW,
    RL,
    NS,
    sT,
    cT,
    hw,
    shape,
    rings,
    bandV: Int32Array.from(bandV),
    bandT: Int32Array.from(bandT),
    armBand,
    armBandT,
    jW: splineWeights(knotY, Jy),
    jZc: zcAt(Jy),
    xcAt,
    armR: (t) => (t < sp.tWrist ? lut(sp.arm.a, sp.arm.s0, sp.arm.inv, t) : 0.035),
    armProbes,
    armMeanShape: armMeanShape(sp, S.czAt),
    zones: new Map(),
  };
}

/**
 * Cuánto corren en promedio, alrededor del bíceps, un nivel de músculo y uno de grasa del brazo. Con eso prepare() saca
 * cuánto del factor del brazo es solo compensación de la forma: con menos grasa el calibrador agrandaba todo el brazo
 * para conservar el perímetro del bíceps, y el antebrazo y el hombro engordaban.
 */
function armMeanShape(sp: Spec, czAt: (t: number) => number): readonly [number, number] {
  const { arm } = shapePatterns({ sp, czAt, torsoCz: () => 0, legCx: () => 0, legCz: () => 0 });
  const [Jx, Jy, Jz] = sp.J;
  const t = sp.tBiceps;
  const o = new Float64Array(8);
  let m = 0;
  let fat = 0;
  for (let k = 0; k < 16; k++) {
    const phi = (k * Math.PI) / 8;
    const l1 = 0.03 * Math.sin(phi);
    const sT = Math.sin(sp.thetaT);
    const cT = Math.cos(sp.thetaT);
    arm(Math.abs(Jx + t * sT + l1 * cT), Jy - t * cT + l1 * sT, Jz + czAt(t) + 0.03 * Math.cos(phi), o);
    m += o[4]! / 16;
    fat += o[5]! / 16;
  }
  return [m, fat];
}

// ---------------------------------------------------------------------------------------------
// Zonas: qué parte del cuerpo corresponde a cada medida (para resaltarla en el visor)
// ---------------------------------------------------------------------------------------------

/** Zona para resaltar: la de una medida o la de un ajuste de forma (pecho, abdomen, brazos, piernas). */
export type MannequinZoneKey = MeasureKey | BodyZone;

/**
 * Peso 0..1 por vértice de la zona del cuerpo que cambia con esa medida o ese ajuste de forma. No depende de las
 * medidas (se calcula sobre la plantilla), así que vale para cualquier cuerpo de ese sexo. Altura y peso no tienen
 * zona: todo en cero.
 */
export function mannequinZone(T: MannequinTemplate, key: MannequinZoneKey): Float32Array {
  const cached = T.zones.get(key);
  if (cached) return cached;
  const { vertexCount: nv, Y, WA, AT, H, sp } = T;
  const zone = new Float32Array(nv);
  // Franja de altura (en fracción de la altura) con bordes suaves.
  const band = (f: number, lo0: number, lo1: number, hi0: number, hi1: number) =>
    smoothstep(lo0, lo1, f) * (1 - smoothstep(hi0, hi1, f));
  for (let v = 0; v < nv; v++) {
    const f = Y[v]! / H;
    const wa = WA[v]!;
    const t = AT[v]!;
    let w = 0;
    switch (key) {
      case 'height':
      case 'weight':
        // Son de todo el cuerpo: no se tiñe nada (un tinte parejo lo dejaba verdoso, y por franjas parecía un
        // pantalón con guantes). La altura se muestra en el visor con una regla al costado.
        break;
      case 'neck':
        w = (1 - wa) * band(f, 0.822, 0.838, 0.878, 0.895);
        break;
      case 'chest':
        w = (1 - wa) * band(f, 0.655, 0.685, 0.775, 0.8);
        break;
      case 'waist':
      case 'abdomen':
        w = (1 - wa) * band(f, 0.525, 0.56, 0.645, 0.675);
        break;
      case 'arm':
        w = wa * smoothstep(0.02, 0.09, t) * (1 - smoothstep(sp.tElbow - 0.03, sp.tElbow + 0.03, t));
        break;
      case 'arms':
        // El ajuste es de todo el brazo, del hombro a la muñeca (la mano no cambia).
        w = wa * (1 - smoothstep(sp.tWrist - 0.03, sp.tWrist, t));
        break;
      case 'legs':
        w = (1 - wa) * band(f, 0.04, 0.07, 0.45, 0.49);
        break;
      case 'back':
        // Contorno de hombros: los deltoides y la franja alta del tronco.
        w = Math.max((1 - wa) * band(f, 0.755, 0.785, 0.825, 0.845), wa * (1 - smoothstep(0.1, 0.19, t)));
        break;
    }
    zone[v] = w;
  }
  T.zones.set(key, zone);
  return zone;
}

// ---------------------------------------------------------------------------------------------
// Cuerpo deformable: una instancia = una copia de posiciones y normales sobre la plantilla del sexo
// ---------------------------------------------------------------------------------------------

// Contornos que NO se miden: se estiman con el IMC (regresiones antropométricas aproximadas, en cm para la altura de referencia).
// Muslo y pantorrilla crecen con el peso algo más que la regresión media: con menos, un cuerpo pesado o atlético quedaba
// como un tronco sobre palitos.
type Fit = readonly [number, number];
const BMI_MODEL: Record<BodySex, { hRef: number; bmiRef: number; hip: Fit; thigh: Fit; calf: Fit; waist: Fit }> = {
  male: { hRef: 175, bmiRef: 24.5, hip: [57, 1.63], thigh: [27, 1.15], calf: [21.5, 0.66], waist: [88, 2.7] },
  female: { hRef: 163, bmiRef: 22.5, hip: [54, 1.9], thigh: [26.5, 1.21], calf: [21, 0.645], waist: [72, 2.3] },
};
const MAX_ARM_ANGLE = (28 * Math.PI) / 180;
// Medio ancho (m, en la plantilla) de la franja del costado donde se mezclan el factor de fondo de adelante y el de atrás.
const SEAM = 0.035;

/** Acota cada medida a BODY_LIMITS (y cae al valor por defecto si no es un número): así ninguna cuenta da NaN. */
export function clampBodyMeasures(sex: BodySex, measures: Partial<BodyMeasures> | null | undefined): BodyMeasures {
  const out = { ...BODY_DEFAULTS[sex] };
  for (const key of MEASURE_KEYS) {
    const v = Number(measures?.[key]);
    if (Number.isFinite(v)) out[key] = clamp(v, BODY_LIMITS[key].min, BODY_LIMITS[key].max);
  }
  return out;
}

export type Mannequin = {
  readonly sex: BodySex;
  readonly template: MannequinTemplate;
  /** Posiciones y normales por vértice (xyz). Son siempre los mismos buffers: deform() escribe encima. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Caja del cuerpo después del último deform(). */
  readonly bounds: MannequinBounds;
  /**
   * Deforma el cuerpo a estas medidas (acotadas a BODY_LIMITS) y devuelve su caja. Con medidas coherentes, lo que mide
   * la malla coincide con lo pedido (error < 0,5 %; < 1 % en espalda). Con combinaciones contradictorias el cuerpo se
   * muestra saturado y no coincide: el contorno de hombros no puede ser menor que el del pecho con los brazos, así
   * que una espalda mucho más chica que lo que permiten el pecho o los brazos deja la figura en el mínimo posible.
   * `shape` (por defecto la neutra) cambia la forma de pecho, abdomen y brazo con los mismos perímetros medidos, y el
   * volumen de las piernas, que no se miden. Sin forma o con la neutra el resultado es exactamente el mismo.
   */
  deform(measures: BodyMeasures, shape?: BodyShape | null): MannequinBounds;
  /** Perímetros reales (cm) de la malla tal como quedó: corta con planos, sin usar nada del calibrador. */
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
// el pectoral es una placa ancha y, marcado de más, se leía como un estante; aplanado del todo, la grasa lo dejaba chato.
// En el abdomen más: es donde el relieve dice "músculo" y, en el tamaño del celular, con menos no se notaba cada nivel.
const RELIEF_FAT = [0.25, 0.6, 0.5] as const;
const RELIEF_MUSCLE = [0.15, 0.7, 0.45] as const;
// Con -1,4 el relieve llega a 2,4 veces el de la plantilla: marcado, sin caricatura.
const SOFT_MIN = -1.4;

export function createMannequin(sexIn: BodySex, measures?: BodyMeasures, shape?: BodyShape | null): Mannequin {
  const T = getMannequinTemplate(sexIn);
  const sex = T.sex;
  const sp = T.sp;
  const nv = T.vertexCount;
  const P = new Float32Array(nv * 3);
  const N = new Float32Array(nv * 3);
  const nk = T.knotY.length;
  const na = T.armKnotT.length;
  // Factores por nudo, con un casillero repetido en cada punta (así la interpolación no necesita casos especiales en las puntas).
  const KX = new Float64Array(nk + 2);
  const KZF = new Float64Array(nk + 2);
  const KZB = new Float64Array(nk + 2);
  const KA = new Float64Array(na + 2);
  const KY = new Float64Array(nk);
  // Factores libres: los resuelve el calibrador.
  const f: Record<FreeFactor, number> = { neck: 1, chest: 1, waist: 1, arm: 1, sh: 1 };
  // lean: 0..1, cuánto más pecho que cintura (atlético). soft: 1 = la grasa tapa el relieve muscular, < 0 = más marcado que la plantilla.
  const st = {
    sB: 1,
    sH: 1,
    rel: 1,
    hip: 1,
    thigh: 1,
    calf: 1,
    lean: 0,
    soft: 0,
    theta: sp.relax,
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
  const RSOFT = new Float64Array(3);
  let shaped = false;
  let torsoShaped = false; // alguna zona que no es el brazo: puede correr el costado del tronco
  function setShape(s: BodyShape | null | undefined) {
    shaped = false;
    for (let z = 0; z < SHAPE_ZONES; z++) {
      const level = s?.[BODY_ZONES[z]!];
      LM[z] = shapeLevel(level?.muscle);
      LF[z] = shapeLevel(level?.fat);
      if (LM[z] || LF[z]) shaped = true;
    }
    torsoShaped = !!(LM[0] || LF[0] || LM[1] || LF[1] || LM[3] || LF[3]);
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

  // El menor ángulo (desde el relajado) con el que ningún punto de prueba del brazo atraviesa el tronco; `side`: con lo
  // que la forma corre el costado del tronco.
  function armAngle(side: boolean): number {
    const sB = st.sB;
    let th = sp.relax;
    for (; th < MAX_ARM_ANGLE; th += 0.005) {
      const s = Math.sin(th);
      const c = Math.cos(th);
      let ok = true;
      for (const [t, gap] of T.armProbes) {
        const yT = T.yMin + (st.Jy - sB * t * c) / sB;
        const b = clamp(((yT - T.yMin) / (T.yMax - T.yMin)) * (HWN - 1), 0, HWN - 1) | 0;
        const xc = T.xcAt(yT);
        const half = T.hw[b]! - xc + (side && shaped ? sideGrowth(b) : 0);
        const wide = xc * sB + half * at(KX, splineWeights(T.knotY, yT));
        if (st.Jx + sB * t * s - T.armR(t) * at(KA, splineWeights(T.armKnotT, t)) < wide + gap * sB) {
          ok = false;
          break;
        }
      }
      if (ok) break;
    }
    return th;
  }
  // Ángulo del brazo del mismo cuerpo sin forma (ver prepare), o null sin forma.
  let armLock: number | null = null;
  let lockKey = '';

  // De los factores a los nudos de escala de cada región.
  function prepare() {
    const { sB, sH, rel, lean: lam } = st;
    const C = f.chest;
    const Hp = st.hip;
    const fat = Math.max(0, rel - 1);
    // Pecho: hasta el tamaño del "marco" (hombros) crece parejo. Lo que sobra va adelante si es grasa o busto,
    // y a los costados y atrás (dorsales, espalda alta) si el cuerpo es atlético: de ahí sale la "V".
    const cBase = Math.min(C, f.sh);
    const cE = Math.max(0, C - f.sh);
    const Cx = cBase + mix(0.5, 1.05, lam) * cE;
    const Czf = cBase + mix(1.5, 0.9, lam) * cE;
    const Czb = cBase + mix(0.65, 1.15, lam) * cE;
    // Panza: hasta la cintura "magra" crece pareja; lo que sobra va casi todo hacia adelante, algo a los costados y poco atrás.
    const lean = 0.5 * (C + Hp);
    const base = Math.min(f.waist, lean);
    const E = Math.max(0, f.waist - lean);
    const Wx = base + 0.45 * E;
    const Wzf = base + 2.9 * E;
    const Wzb = base + 0.25 * E;
    const sag = clamp(E / 0.3, 0, 1); // con mucha panza el punto más saliente baja del ombligo
    // Fondo del tórax a la altura de los hombros: sigue al pecho solo en parte (un busto grande no agranda la espalda alta).
    const frame = sB * Math.pow(rel, 0.4);
    const SHzf = mix(frame, Czf, 0.3);
    const SHzb = mix(frame, Czb, 0.4 + 0.3 * lam);
    const head = sH * Math.pow(rel, 0.15);
    const ankle = sB * Math.pow(rel, 0.3);
    const knee = 0.5 * sB * Math.pow(rel, 0.35) + 0.25 * (st.calf + st.thigh);
    setKnot(K.foot, sB);
    setKnot(K.ankle, ankle);
    setKnot(K.calf, st.calf);
    setKnot(K.knee, knee);
    // Con mucha panza el frente del muslo acompaña un poco: si no, la panza queda colgando como un delantal.
    setKnot(K.thigh, st.thigh, mix(st.thigh, Math.max(st.thigh, Wzf), 0.1 * sag), st.thigh);
    const cr = 0.5 * (st.thigh + Hp);
    // La panza es redonda de perfil: tiene el máximo entre el ombligo y el bajo vientre y vuelve en curva hasta el
    // pubis, y deja marcado el pliegue debajo del pecho (sin él, el tronco era un barril). Si el bajo vientre sobresale
    // más que el ombligo y la cadera corta de golpe, de perfil termina en pico y de frente deja una repisa oscura que se
    // lee como cinturón; si la cadera la acompaña de más, la panza cae casi hasta el pubis como una bolsa.
    setKnot(K.crotch, cr, mix(cr, Wzf, 0.15 + 0.1 * sag), cr);
    setKnot(K.hip, mix(Hp, Wx, 0.3), mix(Hp, Wzf, 0.5 + 0.12 * sag), Hp);
    setKnot(K.lowBelly, mix(Hp, Wx, 0.65), mix(Hp, Wzf, 0.92), mix(Hp, Wzb, 0.5));
    setKnot(K.waist, Wx, Wzf, Wzb);
    setKnot(K.underbust, mix(Cx, Wx, 0.5), mix(Czf, Wzf, 0.42), mix(Czb, Wzb, 0.5));
    setKnot(K.chest, Cx, Czf, Czb);
    setKnot(K.armpit, mix(Cx, f.sh, 0.5), mix(Czf, SHzf, 0.5), mix(Czb, SHzb, 0.5));
    setKnot(K.shoulder, f.sh, SHzf, SHzb);
    // Cuello: hasta el tamaño de la cabeza crece parejo. Lo que sobra va más hacia adelante (papada) que a los
    // costados, y la mandíbula engorda con él: un cuello más ancho que la cara, con la mandíbula sin tocar, se leía
    // como un collarín ortopédico (escalón debajo de la mandíbula).
    const nE = Math.max(0, f.neck - head);
    const nB = f.neck - nE;
    const Nx = nB + 0.7 * nE;
    const Nzf = nB + 1.4 * nE;
    const Nzb = nB + 0.8 * nE;
    const jaw = Math.max(mix(f.neck, head, 0.6), Nx);
    // Trapecio: la parte ancha de arriba del hombro sigue al hombro (si siguiera al cuello, un cuello grueso la
    // estiraba como una bandeja) y el arranque del cuello sigue al cuello: entre los dos queda una rampa, no una repisa.
    setKnot(K.shoulderTop, f.sh, SHzf, SHzb);
    setKnot(K.trap, mix(f.sh, Nx, 0.9), mix(SHzf, Nzf, 0.9), mix(SHzb, Nzb, 0.9));
    setKnot(K.neck, Nx, Nzf, Nzb);
    setKnot(K.neckTop, Nx, Nzf, Nzb);
    setKnot(K.jaw, jaw, Math.max(jaw * (1 + 0.45 * fat), nB + 1.1 * nE), jaw); // papada con el peso
    setKnot(K.top, head);
    for (const A of [KX, KZF, KZB]) {
      A[0] = A[1]!;
      A[nk + 1] = A[nk]!;
    }
    // Alturas: el cuerpo escala con sB y la cabeza con sH (una persona alta no tiene la cabeza proporcionalmente más grande).
    for (let k = 0; k < nk; k++) {
      KY[k] = k <= K.neckTop ? sB * (T.knotY[k]! - T.yMin) : KY[k - 1]! + sH * (T.knotY[k]! - T.knotY[k - 1]!);
    }
    // El bíceps lleva el factor que calibra su perímetro. El resto del brazo sigue a ese factor sin la parte que solo
    // compensa la forma: si no, con menos grasa (que achica el bíceps y el calibrador lo devuelve agrandando) el
    // antebrazo y el hombro engordaban.
    const Am = f.arm;
    const A = shaped ? Am * (1 + (LM[2]! * T.armMeanShape[0] + LF[2]! * T.armMeanShape[1]) / T.armR(sp.tBiceps)) : Am;
    // Hacia la axila el brazo engorda menos que en el bíceps: con todo parejo, un brazo de 55 cm era un globo que se
    // metía en el costado del pecho y dejaba una costura en la axila.
    // Los nudos vecinos del bíceps, a mitad de camino: con el salto entero el anillo del calibrador y el corte con el
    // que se mide el brazo dejaban de coincidir (0,5 % de error con brazos en -2).
    const Ah = 0.5 * (Am + A);
    KA[1] = mix(sB, A, 0.4);
    KA[2] = mix(sB, Ah, 0.68);
    KA[3] = Am;
    KA[4] = mix(sB * Math.pow(rel, 0.4), Ah, 0.5);
    KA[5] = mix(sB * Math.pow(rel, 0.6), A, 0.55);
    KA[6] = sB * Math.pow(rel, 0.25);
    KA[7] = sB;
    KA[0] = KA[1]!;
    KA[na + 1] = KA[na]!;
    // Articulación del hombro: se mueve con el tronco.
    const jw = T.jW;
    const J = sp.J;
    const dz = J[2] - T.jZc;
    st.Jx = J[0] * at(KX, jw);
    st.Jy = KY[jw[0]]! + (KY[jw[0] + 1]! - KY[jw[0]]!) * jw[5];
    const tb = clamp((dz + SEAM) / (2 * SEAM), 0, 1); // misma mezcla adelante-atrás que en apply()
    st.Jz = T.jZc * sB + dz * mix(at(KZB, jw), at(KZF, jw), tb * tb * (3 - 2 * tb));
    // Ángulo del brazo: relajado, y se abre lo justo para no atravesar cadera ni panza. Con forma, la pose es la del
    // mismo cuerpo sin forma (armLock) más lo que se abre porque el costado del tronco creció: la forma del brazo y los
    // hombros que el calibrador corre para conservar la espalda no la mueven (el brazo y la espalda se empujaban entre
    // sí, y un nivel de músculo o de grasa en el brazo abría o cerraba la mano 2 cm).
    const th =
      armLock === null
        ? armAngle(true)
        : torsoShaped
          ? Math.max(sp.relax, armLock + armAngle(true) - armAngle(false))
          : armLock;
    st.theta = th;
    st.dTheta = th - sp.thetaT;
    st.sinD = Math.sin(st.dTheta);
    st.cosD = Math.cos(st.dTheta);
  }

  // Aplica la deformación a una lista de vértices (o a todos). Con withNormals también lleva la normal exacta de la
  // plantilla a través de la deformación (transpuesta inversa del jacobiano): el sombreado queda liso aunque la malla sea gruesa.
  function apply(list: Int32Array | null, withNormals: boolean) {
    const { sB, Jx, Jy, Jz, dTheta, sinD, cosD, soft } = st;
    const {
      SGN,
      X,
      Z,
      SEG,
      CW,
      CDW,
      WL,
      XC,
      ZC,
      XCD,
      ZCD,
      MCL,
      WA,
      AT,
      A1,
      A2,
      AC2,
      AC2D,
      ASEG,
      AW,
      ADW,
      N0,
      GW,
      RL,
      NS,
      IH,
    } = T;
    const { sT, cT } = T;
    const { zi: ZI, hm: HM, hf: HF, nm: NM, nf: NF, rz: RZ, rzd: RZD } = T.shape;
    const n = list ? list.length : nv;
    for (let i = 0; i < n; i++) {
      const v = list ? list[i]! : i;
      const k = SEG[v]!;
      const c = 4 * v;
      const g = 3 * v;
      const w0 = CW[c]!;
      const w1 = CW[c + 1]!;
      const w2 = CW[c + 2]!;
      const w3 = CW[c + 3]!;
      // Relieve muscular: se aplana con la grasa (soft > 0) o se marca más (soft < 0), en posición y en sombreado.
      // La forma por zona lo corre más: cada vértice según de qué zona es su relieve.
      let x0 = X[v]!;
      let z0 = Z[v]!;
      let a0 = N0[g]!;
      let a1 = N0[g + 1]!;
      let a2 = N0[g + 2]!;
      let at0 = AT[v]!;
      let a10 = A1[v]!;
      let a20 = A2[v]!;
      const rl = RL[v]!;
      if (rl !== 0) {
        let sv = soft;
        let dsv = 0; // cambio de sv con la altura (1/m), donde pasa de una zona a otra
        if (shaped) {
          // En un cuerpo con mucha panza (soft cerca de 1) la forma casi no marca el relieve: abdominales marcados sobre
          // un tronco de barril se leían como una grilla pegada (con 0,65 todavía se dibujaba en 122 cm de cintura).
          const k = soft > 0 ? 1 - 0.85 * soft : 1;
          sv += k * (RZ[g]! * RSOFT[0]! + RZ[g + 1]! * RSOFT[1]! + RZ[g + 2]! * RSOFT[2]!);
          if (sv < SOFT_MIN) sv = SOFT_MIN;
          else if (sv > 1) sv = 1;
          else dsv = k * (RZD[g]! * RSOFT[0]! + RZD[g + 1]! * RSOFT[1]! + RZD[g + 2]! * RSOFT[2]!);
        }
        x0 -= sv * rl * NS[g]!;
        z0 -= sv * rl * NS[g + 2]!;
        a0 += sv * (NS[g]! - a0);
        a1 += sv * (NS[g + 1]! - a1);
        a2 += sv * (NS[g + 2]! - a2);
        if (dsv !== 0) {
          // La normal de la superficie corrida también se inclina con el gradiente de sv: rl · (ŷ sobre la superficie).
          const k = rl * dsv;
          const n1 = N0[g + 1]!;
          a0 -= k * n1 * N0[g]!;
          a1 += k * (1 - n1 * n1);
          a2 -= k * n1 * N0[g + 2]!;
        }
      }
      // Forma por zona: la superficie se corre a lo largo de su normal (la del tronco en x, z; la del brazo en su
      // marco) y la normal cambia con ella. Antes de escalar: el calibrador mide con la forma ya puesta.
      if (shaped) {
        const s = 2 * v;
        const zA = ZI[s]!;
        const zB = ZI[s + 1]!;
        const mA = LM[zA]!;
        const fA = LF[zA]!;
        const mB = LM[zB]!;
        const fB = LF[zB]!;
        if (mA !== 0 || fA !== 0 || mB !== 0 || fB !== 0) {
          const d = mA * HM[s]! + fA * HF[s]! + mB * HM[s + 1]! + fB * HF[s + 1]!;
          const n0 = N0[g]!;
          const n1 = N0[g + 1]!;
          const n2 = N0[g + 2]!;
          x0 += d * n0;
          z0 += d * n2;
          at0 += d * (n0 * sT - n1 * cT);
          a10 += d * (n0 * cT + n1 * sT);
          a20 += d * n2;
          const o = 3 * s;
          a0 += mA * NM[o]! + fA * NF[o]! + mB * NM[o + 3]! + fB * NF[o + 3]!;
          a1 += mA * NM[o + 1]! + fA * NF[o + 1]! + mB * NM[o + 4]! + fB * NF[o + 4]!;
          a2 += mA * NM[o + 2]! + fA * NF[o + 2]! + mB * NM[o + 5]! + fB * NF[o + 5]!;
        }
      }
      const xc = XC[v]!;
      const zc = ZC[v]!;
      const dx = x0 - xc;
      const dz = z0 - zc;
      const sx = w0 * KX[k]! + w1 * KX[k + 1]! + w2 * KX[k + 2]! + w3 * KX[k + 3]!;
      // Fondo: un factor para adelante y otro para atrás. En el costado (dz cerca de 0) se pasa de uno a otro de a
      // poco: con un corte seco, una panza grande dejaba una arista vertical en el flanco.
      const KZ = dz >= 0 ? KZF : KZB;
      let sz = w0 * KZ[k]! + w1 * KZ[k + 1]! + w2 * KZ[k + 2]! + w3 * KZ[k + 3]!;
      let fb = dz >= 0 ? 1 : 0; // cuánto pesa el factor de adelante
      let dsz = 0; // derivada de sz con dz
      if (dz < SEAM && dz > -SEAM) {
        const KO = dz >= 0 ? KZB : KZF;
        const so = w0 * KO[k]! + w1 * KO[k + 1]! + w2 * KO[k + 2]! + w3 * KO[k + 3]!;
        const tb = (dz + SEAM) / (2 * SEAM);
        fb = tb * tb * (3 - 2 * tb);
        const szf = dz >= 0 ? sz : so;
        const szb = dz >= 0 ? so : sz;
        sz = szb + (szf - szb) * fb;
        dsz = ((szf - szb) * 6 * tb * (1 - tb)) / (2 * SEAM);
      }
      let x = xc * sB + dx * sx;
      let y = KY[k]! + (KY[k + 1]! - KY[k]!) * WL[v]!;
      let z = zc * sB + dz * sz;
      const m = MCL[v]!;
      let ef = 1;
      if (m > 0 && x < m) {
        ef = Math.exp((x - m) / m);
        x = m * ef;
      }
      const wa = WA[v]!;
      // Jacobiano de la parte "columna" (tronco, piernas, cabeza): [[j00, j01, 0], [0, j11, 0], [0, j21, j22]].
      let j00 = 0;
      let j01 = 0;
      let j11 = 0;
      let j21 = 0;
      let j22 = 0;
      let nx = 0;
      let ny = 0;
      let nz = 0;
      if (withNormals) {
        const d0 = CDW[c]!;
        const d1 = CDW[c + 1]!;
        const d2 = CDW[c + 2]!;
        const d3 = CDW[c + 3]!;
        j00 = sx * ef;
        j01 = (XCD[v]! * (sB - sx) + dx * (d0 * KX[k]! + d1 * KX[k + 1]! + d2 * KX[k + 2]! + d3 * KX[k + 3]!)) * ef;
        j11 = (KY[k + 1]! - KY[k]!) * IH[k]!;
        j22 = sz + dz * dsz;
        const dF = d0 * KZF[k]! + d1 * KZF[k + 1]! + d2 * KZF[k + 2]! + d3 * KZF[k + 3]!;
        const dB = d0 * KZB[k]! + d1 * KZB[k + 1]! + d2 * KZB[k + 2]! + d3 * KZB[k + 3]!;
        j21 = ZCD[v]! * (sB - j22) + dz * (dB + (dF - dB) * fb);
        if (wa === 0) {
          nx = a0 / j00;
          nz = a2 / j22;
          ny = (a1 - j01 * nx - j21 * nz) / j11;
        }
      }
      if (wa > 0) {
        // Brazo: escala a lo largo y radial en su marco; después todo gira alrededor del hombro un ángulo proporcional
        // al peso (giro mezclado, no posiciones mezcladas: el hombro se dobla sin perder volumen ni dejar costuras).
        const ak = ASEG[v]!;
        const sa = AW[c]! * KA[ak]! + AW[c + 1]! * KA[ak + 1]! + AW[c + 2]! * KA[ak + 2]! + AW[c + 3]! * KA[ak + 3]!;
        const t = at0 * sB;
        const r1 = a10 * sa;
        const r2 = AC2[v]! * sB + (a20 - AC2[v]!) * sa;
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
        const fx = cr * bx - sr * by;
        const fy = sr * bx + cr * by;
        if (withNormals) {
          const sad =
            ADW[c]! * KA[ak]! + ADW[c + 1]! * KA[ak + 1]! + ADW[c + 2]! * KA[ak + 2]! + ADW[c + 3]! * KA[ak + 3]!;
          const q = a10 * sad;
          const b = AC2D[v]! * (sB - sa) + (a20 - AC2[v]!) * sad;
          const t0 = sB * sT;
          const t1 = -sB * cT;
          const u0 = q * sT + sa * cT;
          const u1 = -q * cT + sa * sT;
          // Jacobiano del brazo sin girar, mezclado con el del tronco (incluye el término del gradiente del peso).
          const ex = ux - (x - Jx);
          const ey = uy - (y - Jy);
          const ez = Jz + r2 - z;
          const g0 = GW[g]!;
          const g1 = GW[g + 1]!;
          const g2 = GW[g + 2]!;
          const b00 = wc * j00 + wa * (sT * t0 + cT * u0) + ex * g0;
          const b01 = wc * j01 + wa * (sT * t1 + cT * u1) + ex * g1;
          const b02 = ex * g2;
          const b10 = wa * (-cT * t0 + sT * u0) + ey * g0;
          const b11 = wc * j11 + wa * (-cT * t1 + sT * u1) + ey * g1;
          const b12 = ey * g2;
          const r20 = wa * b * sT + ez * g0;
          const r21 = wc * j21 - wa * b * cT + ez * g1;
          const r22 = wc * j22 + wa * sa + ez * g2;
          // Giro (y su variación con el peso).
          const h0 = -fy * dTheta;
          const h1 = fx * dTheta;
          const r00 = cr * b00 - sr * b10 + h0 * g0;
          const r01 = cr * b01 - sr * b11 + h0 * g1;
          const r02 = cr * b02 - sr * b12 + h0 * g2;
          const r10 = sr * b00 + cr * b10 + h1 * g0;
          const r11 = sr * b01 + cr * b11 + h1 * g1;
          const r12 = sr * b02 + cr * b12 + h1 * g2;
          // Transpuesta inversa por cofactores: (fila1 x fila2, fila2 x fila0, fila0 x fila1) · n.
          nx = (r11 * r22 - r12 * r21) * a0 + (r12 * r20 - r10 * r22) * a1 + (r10 * r21 - r11 * r20) * a2;
          ny = (r21 * r02 - r22 * r01) * a0 + (r22 * r00 - r20 * r02) * a1 + (r20 * r01 - r21 * r00) * a2;
          nz = (r01 * r12 - r02 * r11) * a0 + (r02 * r10 - r00 * r12) * a1 + (r00 * r11 - r01 * r10) * a2;
        }
        x = Jx + fx;
        y = Jy + fy;
        z = bz;
      }
      const sgn = SGN[v]!;
      P[g] = sgn * x;
      P[g + 1] = y;
      P[g + 2] = z;
      if (withNormals) {
        const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        N[g] = sgn * nx * l;
        N[g + 1] = ny * l;
        N[g + 2] = nz * l;
      }
    }
  }

  // Busca el factor con el que medirCm() da el objetivo y devuelve el error relativo con el que arrancó. Avanza por
  // secante, pero sin salirse nunca del intervalo donde ya se sabe que está la solución (la medida crece con el
  // factor): si la secante se va afuera, parte el intervalo al medio. Hace falta porque la medida de la espalda pega
  // saltitos (el brazo se abre de a pasos) y una secante sola podía irse a un tope y quedarse ahí.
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
    prepare();
    apply(r.verts, false);
    return 100 * loopLength(P, r);
  };
  const yBack = () => st.sB * (T.yDelt - T.yMin);
  const backCm = () => {
    prepare();
    apply(T.bandV, false);
    return 100 * hullPerimeterAtY(P, T.index, T.bandT, yBack());
  };

  function deform(mIn: BodyMeasures, shapeIn?: BodyShape | null): MannequinBounds {
    const m = clampBodyMeasures(sex, mIn);
    setShape(shapeIn);
    armLock = null;
    if (shaped) {
      // La pose del brazo sale del mismo cuerpo sin forma (ver prepare): se calibra una vez sin forma por cada juego de
      // medidas (mover un ajuste de forma no cambia las medidas, así que casi siempre ya está).
      const key = MEASURE_KEYS.map((k) => m[k]).join();
      if (key !== lockKey) {
        setShape(null);
        calibrate(m);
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
    apply(null, true);
    return measureBounds();
  }

  let lockTheta: number = sp.relax;

  // Resuelve los factores libres para que la malla mida lo pedido.
  function calibrate(m: BodyMeasures) {
    const d = BODY_DEFAULTS[sex];
    const bm = BMI_MODEL[sex];
    const R = T.rings;
    const hM = m.height / 100;
    const bmi = m.weight / (hM * hM);
    st.sH = Math.sqrt(hM / T.H);
    const yN = T.knotY[K.neckTop]!;
    st.sB = (hM - st.sH * (T.yMax - yN)) / (yN - T.yMin);
    st.rel = clamp(Math.sqrt(bmi / bm.bmiRef), 0.7, 1.9);
    // Forma del cuerpo, leída de las medidas (no de los factores que se están resolviendo): pecho y cintura relativos al cuerpo por defecto.
    const hk = d.height / m.height;
    const chestRel = (m.chest / d.chest) * hk;
    const waistRel = (m.waist / d.waist) * hk;
    st.lean = clamp((chestRel - waistRel - 0.03) / 0.2, 0, 1);
    st.soft = clamp(2.2 * (waistRel - 1.04), 0, 1) - 0.4 * st.lean;
    // Cadera y muslo: el IMC no distingue músculo de grasa; si la cintura es más chica que la esperable para ese IMC, se achican.
    const wRatio = clamp((m.waist * bm.hRef) / m.height / (bm.waist[0] + bm.waist[1] * (bmi - bm.bmiRef)), 0.8, 1.25);
    const est = ([a, b]: Fit, r: Ring, kw: number) =>
      clamp(((a + b * bmi) * (1 + kw * (wRatio - 1)) * (m.height / bm.hRef)) / (100 * r.len0), 0.55, 2.4);
    st.hip = est(bm.hip, R.hip, 0.3);
    st.thigh = est(bm.thigh, R.thigh, 0.15);
    st.calf = est(bm.calf, R.calf, 0);
    // Si el peso contradice a la cintura medida, manda la cintura: la cadera estimada no se aleja demasiado de ella.
    const fw = m.waist / (100 * R.waist.len0);
    const hip = clamp(st.hip, 0.8 * fw, 1.4 * fw);
    st.thigh *= Math.sqrt(hip / st.hip);
    st.hip = hip;
    // Punto de partida: proporción directa; después se corrige midiendo. Los hombros arrancan siempre de 1 (y no del
    // resultado anterior) para que las mismas medidas den siempre exactamente el mismo cuerpo.
    f.neck = m.neck / (100 * R.neck.len0);
    f.chest = m.chest / (100 * R.chest.len0);
    f.waist = m.waist / (100 * R.waist.len0);
    f.arm = m.arm / (100 * R.arm.len0);
    f.sh = 1;
    // Cada medida mueve un poco a las vecinas (el factor de un nudo se promedia con los de al lado), así que se
    // repasa hasta que una pasada entera arranca ya ajustada: al menos 4 pasadas y a lo sumo 8.
    // El orden importa: la espalda va antes que los contornos. Su medida pega saltitos (el brazo se abre de a pasos
    // para no atravesar el cuerpo) y puede hacer saltar a los hombros en la última pasada; resolviendo después
    // cuello, cintura y pecho, esos quedan exactos y el salto se lo lleva la espalda, que tolera el doble.
    let before = Infinity;
    for (let sweep = 0; sweep < 8; sweep++) {
      const worst = Math.max(
        solve('arm', 0.4, 3, ringCm(R.arm), m.arm),
        solve('sh', 0.6, 1.9, backCm, m.back),
        solve('neck', 0.4, 2.6, ringCm(R.neck), m.neck),
        solve('waist', 0.4, 3.2, ringCm(R.waist), m.waist),
        solve('chest', 0.4, 2.6, ringCm(R.chest), m.chest),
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
    for (let i = 0; i < P.length; i += 3) {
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
    const bx = st.Jx + st.sB * sp.tBiceps * sinT;
    const by = st.Jy - st.sB * sp.tBiceps * cosT;
    const armLp = pickLoop(P, sliceLoops(P, T.index, tris, bx, by, st.Jz, sinT, -cosT, 0), bx, by, st.Jz);
    return armLp ? 100 * loopLength(P, armLp) : 0;
  }

  function measure(): MannequinMeasured {
    const idx = T.index;
    const cut = (k: number, cz: number) => {
      const lp = pickLoop(P, sliceLoops(P, idx, null, 0, KY[k]!, 0, 0, 1, 0), 0, KY[k]!, cz);
      return lp ? 100 * loopLength(P, lp) : 0;
    };
    return {
      height: 100 * (bounds.yMax - bounds.yMin),
      neck: cut(K.neck, st.Jz),
      chest: cut(K.chest, 0),
      waist: cut(K.waist, 0),
      arm: armCm(),
      back: 100 * hullPerimeterAtY(P, idx, null, yBack()),
    };
  }

  const body: Mannequin = { sex, template: T, positions: P, normals: N, bounds, deform, measure };
  deform(measures ?? BODY_DEFAULTS[sex], shape);
  return body;
}
