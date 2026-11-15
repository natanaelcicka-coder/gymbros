// Forma por zona del maniquí: más o menos músculo y grasa en pecho, abdomen, brazos y piernas (BodyShape, de -2 a 2).
// Sin DOM y sin three. Unidades: metros, en la plantilla (eje Y hacia arriba, el cuerpo mira a +Z, x >= 0).
//
// Cada zona tiene dos patrones, uno de músculo y uno de grasa: cuánto se corre la superficie a lo largo de su normal por
// cada nivel. Son trazos de escultor, no anatomía: dónde se llena la forma cuando hay más músculo (pectoral, deltoides,
// bíceps, cuádriceps, glúteos, gemelos) y dónde se redondea cuando hay más grasa (busto, panza hacia adelante, costados,
// parte de atrás del brazo, glúteos, muslos y rodillas). Se calculan una vez al armar la plantilla; al deformar solo se
// suman, multiplicados por el nivel de cada zona. Las normales las recalcula la deformación sobre la malla final.
// Además, el nivel corre el "soft" del relieve muscular de la zona (ver apply en mannequin.ts): más músculo o menos grasa
// lo marcan, menos músculo o más grasa lo suavizan.
//
// Las alturas se escriben en "fracción de referencia" (f): la altura de la plantilla llevada, por tramos, a las de un
// cuerpo de referencia (tobillo 0,045, rodilla 0,285, entrepierna 0,472, ombligo 0,605, bajo busto 0,665, tetillas 0,725,
// hombro 0,79). Así cada trazo cae sobre la misma parte del cuerpo en el hombre y en la mujer.
//
// Pecho y cintura se miden: lo que un patrón suma al perímetro a la altura de la cinta, el calibrador lo saca achicando
// toda la región (en un cuerpo con panza, casi todo del frente). Así la grasa del abdomen dejaba la panza como una
// pantalla de lámpara (el bajo vientre se hundía debajo) y la del pecho lo aplanaba arriba. Por eso cada patrón de
// pecho y abdomen lleva un lóbulo atrás, a la altura de su cinta, que devuelve ese perímetro (ver ringFix).
//
// "Más partes" (glúteos, cadera, pantorrillas y busto, un nivel cada una) va aparte, en extraPatterns: un patrón por
// parte, sin relieve propio. El busto no: tiene su propio campo (bustField) y su lóbulo, igual que el pecho.
import { smoothstep, type Neighbors } from './mannequin-mesh';

/** Orden de las zonas en los arrays: el mismo que BODY_ZONES. */
export const SHAPE_ZONES = 4;
/** Casillero vacío: apunta a un nivel que siempre vale 0. */
export const NO_ZONE = 4;
/** Partes de "Más partes", en el orden de BODY_EXTRAS: glúteos, cadera, pantorrillas y busto. */
export const SHAPE_EXTRAS = 4;

export type ShapeData = {
  /** Dos casilleros por vértice (ninguno toca más de dos zonas): zona de cada uno (NO_ZONE = vacío). */
  zi: Uint8Array;
  /** Desplazamiento por nivel a lo largo de la normal de la plantilla (m): músculo y grasa, por casillero. */
  hm: Float32Array;
  hf: Float32Array;
  /** Cuánto del relieve muscular de cada vértice es de pecho, abdomen y piernas (el brazo no tiene relieve). */
  rz: Float32Array;
  /** Por franja de altura (las de `hw`) y zona: cuánto crece hacia afuera el costado por nivel (músculo, grasa). */
  side: Float32Array;
  /** Vértices que tocaban más de dos zonas (debería ser 0: el autochequeo lo avisa). */
  overflow: number;
  /**
   * Lóbulo que devuelve el perímetro de cada patrón de pecho y abdomen (ringFix, m por nivel): pecho m, f, abdomen m, f.
   * El autochequeo lo acota.
   */
  fix: Float64Array;
  /**
   * El del busto no es lineal (achatarlo también alarga el contorno: la cinta deja de meterse entre los pechos): el
   * lóbulo (m) de cada nivel entero de -2 a 2, resuelto aparte; entre niveles se interpola (ver bustLobeAt).
   */
  bustLobes: Float64Array;
  /** Forma del lóbulo del busto por vértice (se multiplica por el lóbulo de su nivel, ver `fix`). */
  hb: Float32Array;
  /** Campo del busto, BUST_STRIDE por vértice (ver bustField y bustOffset). */
  bust: Float32Array;
  /** "Más partes": desplazamiento por nivel a lo largo de la normal, SHAPE_EXTRAS por vértice (ver extraPatterns). */
  hx: Float32Array;
  /** Como `side`, por franja de altura y parte: cuánto crece hacia afuera el costado por nivel. */
  sideX: Float32Array;
};

/** Lo que los patrones necesitan saber del cuerpo de la plantilla. */
export type ShapeGeometry = {
  female: boolean;
  /** Altura de la plantilla llevada a la fracción de referencia (ver arriba). */
  F: (y: number) => number;
  /** Hombro (articulación) y marco del brazo: dirección del brazo (seno y coseno con la vertical). */
  J: readonly [number, number, number];
  sT: number;
  cT: number;
  /** A lo largo del brazo: de metros a la escala de referencia (codo 0,3; muñeca 0,565), y el eje del brazo. */
  armT: (t: number) => number;
  armC1: (t: number) => number;
  armC2: (t: number) => number;
  torsoCz: (y: number) => number;
  legCx: (y: number) => number;
  legCz: (y: number) => number;
  /** Punta del busto o del pectoral (x, y) y punto más saliente del glúteo (x, y), con x >= 0. */
  bust: readonly [number, number];
  glute: readonly [number, number];
  /** Alturas de la cinta del pecho y de la panza. */
  yChest: number;
  yWaist: number;
  /** Pared del pecho debajo del busto (ver fitBustWall); null en la figura masculina. */
  bustWall: BustWall | null;
};

/** Superficie del pecho sin el busto: z = c0 + c1·dx + c2·dy + c3·dx² + c4·dx·dy + c5·dy², con dx, dy desde el centro. */
export type BustWall = { cx: number; cy: number; c: readonly number[] };

// Radio (m, alrededor del centro del busto) donde el busto termina, y el anillo de piel de alrededor que define la pared.
const BUST_R = [0.075, 0.115] as const;
const WALL_RING = [0.095, 0.14] as const;
const BUST_MAX = 0.06; // m: ningún busto sobresale más que esto de la pared
// Busto ("Busto" de "Más partes", solo mujer). Escalar lo que el busto sobresale de la pared lo volvía un cono: medido
// sobre la malla, en +2 la punta se afilaba (radio de 4,7 a 3,2 cm), abajo quedaba un estante de 4 cm y el pliegue
// giraba 85°. De pie, un busto más grande no se afila: se redondea, se llena abajo y baja un poco, con el polo de arriba
// recto. bustField arma la forma de +2 y la de -2 sobre la plantilla, y cada nivel es una mezcla lineal con la de 0
// (como una forma de mezcla de un modelo 3D). La de +2 (dos niveles de lo que sigue):
// - un empuje hacia adelante que crece con lo que sobresale: debajo de la punta y al costado se satura antes de llegar
//   (la punta se traslada en vez de afilarse); arriba crece parejo hasta la punta, así el polo de arriba gira sobre donde
//   arranca y sigue recto (con una campana se abombaba como un implante). Hacia el costado empuja menos;
// - un inflado a lo largo de la normal, centrado un poco debajo de la punta y casi nada arriba: redondea la punta y
//   llena el polo de abajo y el costado, que rueda hacia la axila;
// - una caída, más en la punta que cerca del pliegue;
// todo alisado sobre la malla (sin quiebres). Después, donde la piel quedó cóncava (el pliegue de abajo y del costado),
// se rellena a lo largo de la normal: sin estante ni pliegue duro, también en los cuerpos pesados, donde el pliegue ya
// era duro sin busto (giraba 70°). El pliegue relleno baja: el más cóncavo queda unos 2 cm más abajo en +2, porque el
// relleno lo reparte (dejarlo fijo con la punta bajando y más proyección deja un estante: ver el informe del 15/11).
// El surco con un labio que la malla trae del bajo busto a la axila se alisa en +2. La de -2: lo que sobresale se achica
// en z y el pliegue que queda se rellena igual (sin la rayita dura). Valores ajustados midiendo cortes exactos de la
// malla (radio de la punta, proyección, estante, giro del pliegue, aristas) en f_base, f_athletic, f_heavy y en
// pecho/espalda 1,01 con +2.
const BUST_PUSH = 0.024; // m por nivel, donde ya se saturó
const BUST_SAT = 0.58; // fracción de lo que más sobresale donde se satura el empuje (debajo y al costado de la punta)
const BUST_SAT_UP = 1.05; // la misma, arriba: casi en la punta (la punta está cerca de lo que más sobresale)
const BUST_INFLATE = 0.05; // m por nivel, en el centro de la campana (antes de alisar)
const BUST_INFLATE_R = [0.04, 0.015] as const; // m: desvío de la campana hacia abajo y hacia arriba
const BUST_INFLATE_DY = 0.01; // m: cuánto más abajo de la punta está su centro
const BUST_DROP = 0.014; // m por nivel, en la punta (antes de alisar)
const BUST_SMOOTH = 60; // pasadas de alisado
const BUST_FILL = 80; // pasadas del relleno del pliegue
const BUST_SEAM = 0.3; // alisado del surco de la malla, por pasada (solo en +2)
const BUST_SHRINK = 0.28; // fracción de lo que sobresale que se va por nivel negativo
/** Floats por vértice del campo del busto: x, y, z por nivel positivo y por nivel negativo (x del lado x >= 0). */
export const BUST_STRIDE = 6;
const smootherstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};

/**
 * Ajusta la pared del pecho debajo del busto: una superficie cuadrática sobre el anillo de piel que lo rodea (de
 * frente, del lado de x >= 0). Lo que la piel sobresale de esa pared es el busto (ver bustHeight). Se ajusta dos veces:
 * la segunda, centrada donde el busto sobresale más (la punta del pecho no es el centro del busto).
 */
export function fitBustWall(
  X: Float32Array,
  Y: Float32Array,
  Z: Float32Array,
  N0: Float32Array,
  WA: Float32Array,
  start: readonly [number, number],
): BustWall {
  let wall: BustWall = { cx: start[0], cy: start[1] - 0.01, c: [0, 0, 0, 0, 0, 0] };
  for (let pass = 0; pass < 2; pass++) {
    const A = Array.from({ length: 6 }, () => new Float64Array(6));
    const b = new Float64Array(6);
    const row = new Float64Array(6);
    for (let v = 0; v < X.length; v++) {
      if (WA[v]! > 0 || N0[3 * v + 2]! < 0.3) continue;
      const dx = X[v]! - wall.cx;
      const dy = Y[v]! - wall.cy;
      const r = Math.hypot(dx, dy);
      if (r < WALL_RING[0] || r > WALL_RING[1]) continue;
      row.set([1, dx, dy, dx * dx, dx * dy, dy * dy]);
      for (let i = 0; i < 6; i++) {
        b[i] = b[i]! + row[i]! * Z[v]!;
        for (let j = 0; j < 6; j++) A[i]![j] = A[i]![j]! + row[i]! * row[j]!;
      }
    }
    wall = { ...wall, c: solve6(A, b) };
    if (pass === 1) break;
    // El centro va adonde el busto sobresale más.
    let best = 0;
    let at: readonly [number, number] = [wall.cx, wall.cy];
    for (let v = 0; v < X.length; v++) {
      if (WA[v]! > 0) continue;
      const h = Z[v]! - wallZ(wall, X[v]!, Y[v]!);
      if (h > best && Math.hypot(X[v]! - wall.cx, Y[v]! - wall.cy) < BUST_R[0]) {
        best = h;
        at = [X[v]!, Y[v]!];
      }
    }
    wall = { ...wall, cx: at[0], cy: at[1] - 0.01 };
  }
  return wall;
}

const wallZ = ({ cx, cy, c }: BustWall, x: number, y: number) => {
  const dx = x - cx;
  const dy = y - cy;
  return c[0]! + c[1]! * dx + c[2]! * dy + c[3]! * dx * dx + c[4]! * dx * dy + c[5]! * dy * dy;
};

/**
 * Cuánto sobresale el busto de la pared en ese punto (m), apagado hacia el borde del busto. 0 afuera. Hacia el costado
 * el busto termina antes (la pared ajustada se va hacia atrás y, extrapolada, el costado del tórax debajo de la axila
 * "sobresalía" varios centímetros: con +2 quedaba un pliegue contra el brazo).
 */
export function bustHeight(wall: BustWall, ax: number, y: number, z: number): number {
  const dx = ax - wall.cx;
  const r = Math.hypot(dx > 0 ? 1.8 * dx : dx, y - wall.cy);
  if (r >= BUST_R[1]) return 0;
  const h = z - wallZ(wall, ax, y);
  return h > 0 ? Math.min(h, BUST_MAX) * (1 - smoothstep(BUST_R[0], BUST_R[1], r)) : 0;
}

/** Sistema lineal de 6x6 por eliminación con pivote (las ecuaciones normales del ajuste). */
function solve6(A: Float64Array[], b: Float64Array): number[] {
  const n = 6;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k]![i]!) > Math.abs(A[p]![i]!)) p = k;
    [A[i], A[p]] = [A[p]!, A[i]!];
    [b[i], b[p]] = [b[p]!, b[i]!];
    const d = A[i]![i]! || 1e-12;
    for (let k = i + 1; k < n; k++) {
      const f = A[k]![i]! / d;
      for (let j = i; j < n; j++) A[k]![j] = A[k]![j]! - f * A[i]![j]!;
      b[k] = b[k]! - f * b[i]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let j = i + 1; j < n; j++) s -= A[i]![j]! * x[j]!;
    x[i] = s / (A[i]![i]! || 1e-12);
  }
  return x;
}

type Fn = (ax: number, y: number, z: number, o: Float64Array) => void;
type Inputs = {
  geo: ShapeGeometry;
  nv: number;
  /** 1 = el vértice no lleva forma (cabeza, manos, pies). */
  skip: Uint8Array;
  X: Float32Array;
  Y: Float32Array;
  Z: Float32Array;
  WA: Float32Array;
  /** Normal de la plantilla del lado de x >= 0 (la x espejada en el lado izquierdo). */
  N0: Float32Array;
  hw: Float32Array;
  yMin: number;
  yMax: number;
  /** Vecinos de cada vértice (para alisar el campo del busto). */
  adj: Neighbors;
  /**
   * Perímetro (m) del anillo de la cinta con cada vértice corrido d(v) a lo largo de su normal (en x y z, como al
   * deformar) y, si va, `offset` (x del lado de x >= 0, y, z) que escribe en `out`.
   */
  ringPerimeter: (
    ring: 'chest' | 'waist',
    d: (v: number) => number,
    offset?: (v: number, out: Float64Array) => void,
  ) => number;
  /** Los vértices de ese anillo. */
  ringVerts: (ring: 'chest' | 'waist') => Int32Array;
};

const G2 = (u: number, v: number) => Math.exp(-u * u - v * v);
/** Campana que cae distinto hacia abajo (sd) y hacia arriba (su). */
const bell = (f: number, c: number, sd: number, su: number) => {
  const u = (f - c) / (f < c ? sd : su);
  return Math.exp(-u * u);
};
/** Dirección alrededor de un eje, en grados (0 = adelante, 90 = afuera): [coseno, seno]. */
const dir = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)] as const;
/** Lóbulo: 1 hacia la dirección (ca, sa) y 0 hacia la opuesta. */
const lobe = (c: number, s: number, [ca, sa]: readonly [number, number]) => 0.5 * (1 + c * ca + s * sa);

/**
 * Los patrones de un nivel (+1) para el tronco y las piernas, y para el brazo, en un punto de la plantilla.
 * o = [pecho m, f, abdomen m, f, brazo m, f, piernas m, f]. Exportada para el test de continuidad.
 * `fix`: cuánto lóbulo de atrás lleva cada patrón de pecho (m, f) y abdomen (m, f), a la altura de su cinta (ringFix).
 */
export function shapePatterns(geo: ShapeGeometry, fix: ArrayLike<number> = [0, 0, 0, 0]): { trunk: Fn; arm: Fn } {
  const { F: FY, torsoCz, legCx, legCz, armT, armC1, armC2 } = geo;
  const F = geo.female;
  const [Jx, Jy, Jz] = geo.J;
  const { sT, cT } = geo;
  const aW = F ? 0.84 : 1;
  const [bx, bf] = [geo.bust[0], FY(geo.bust[1])];
  const [gx, gf] = [geo.glute[0], FY(geo.glute[1])];
  const fChest = FY(geo.yChest);
  const fWaist = FY(geo.yWaist);
  // Direcciones del muslo y la pantorrilla (90 = hacia afuera, -90 = hacia adentro) y del brazo (90 = hacia afuera).
  const QUAD = dir(25);
  const ABOVE_KNEE = dir(-45);
  const BACK = dir(180);
  const CALF_OUT = dir(140);
  const CALF_IN = dir(-140);
  const INNER = dir(-90);
  const OUTER = dir(95);
  const KNEE = dir(-35);
  const LATERAL = dir(90);
  const DELT_FRONT = dir(30);
  const DELT_BACK = dir(150);
  const BICEPS = dir(-30);
  const TRICEPS = dir(135);
  const FOREARM = dir(40);
  const ARM_BACK = dir(195);
  const ARMPIT = dir(-100);

  function trunk(ax: number, y: number, z: number, o: Float64Array) {
    o.fill(0);
    const f = FY(y);
    // Alrededor del tronco: c = 1 adelante, 0 al costado, -1 atrás (solo depende de |x|: simétrico y sin quiebre en el medio).
    const dz = z - torsoCz(y);
    const c = dz / (Math.sqrt(ax * ax + dz * dz) || 1);
    const fr = 0.5 * (1 + c);
    if (f > 0.44) {
      const fr15 = fr * Math.sqrt(fr);
      // El lóbulo que devuelve el perímetro: repartido en los costados y atrás, nada adelante. Solo atrás (bk²), con
      // +2 la espalda alta se hundía 7 a 13 mm en la columna.
      const bk = 1 - fr * fr * fr;
      if (f > 0.58) {
        // Pecho. Hombre: más músculo llena el pectoral (abajo, donde se marca su borde, y arriba, bajo la clavícula);
        // más grasa redondea y ablanda la parte de abajo y el costado hacia la axila. Mujer: más músculo levanta el
        // busto (llena arriba, desde la parte alta del busto hasta la clavícula, y lo recoge abajo); más grasa lo agranda,
        // más abajo que arriba, como cae un busto más lleno. Las campanas del busto siguen a su punta (bx, bf).
        const fade = 1 - smoothstep(0.8, 0.84, f);
        if (F) {
          // Con 6 y 6,6 mm por nivel, de perfil en el celular los cinco niveles casi no se distinguían; el busto
          // escaneado es más lleno que el esculpido y pide algo más para que cada nivel se lea.
          o[0] =
            fade *
            fr15 *
            (0.0085 * G2((ax - bx + 0.01) / 0.058, (f - bf - 0.027) / 0.03) -
              0.005 * G2((ax - bx) / 0.05, (f - bf + 0.037) / 0.02));
          // Más grasa: el pecho de arriba (hacia la axila) más lleno y el costado más blando, sin tocar el busto. El
          // busto lo maneja "Busto" en "Más partes": con los dos agrandándolo, eran dos controles para lo mismo.
          o[1] =
            fade *
            (0.0065 * fr15 * Math.exp(-(((ax - bx - 0.03) / 0.07) ** 2)) * bell(f, bf + 0.045, 0.025, 0.03) +
              0.0035 * G2((f - bf + 0.01) / 0.035, (c - 0.1) / 0.3));
        } else {
          // El músculo llena todo el pectoral, más arriba y hacia afuera que la placa del relieve (que ya marca el borde).
          o[0] =
            fade *
            fr15 *
            (0.0042 * G2((ax - 0.085) / 0.055, (f - bf - 0.01) / 0.032) +
              0.0028 * G2((ax - 0.065) / 0.05, (f - bf - 0.05) / 0.022));
          // La grasa: un volumen blando y redondo que cae sobre el borde de abajo (el relieve se suaviza, no se borra).
          o[1] =
            fade *
            (0.006 * fr15 * Math.exp(-(((ax - 0.085) / 0.06) ** 2)) * bell(f, bf - 0.02, 0.026, 0.035) +
              0.0026 * G2((f - bf + 0.005) / 0.035, (c - 0.25) / 0.35));
        }
        // Sobre la columna, la mitad (un cuarto en la mujer): con el busto más grande, en un cuerpo pesado la espalda se
        // corría casi 5 mm por nivel; lo lleva más el costado del tórax (el mismo contorno con más busto es un tórax más
        // angosto).
        const ring = fade * bk * (1 - (F ? 0.75 : 0.5) * (1 - fr) ** 4) * bell(f, fChest, 0.03, 0.03);
        o[0] += fix[0]! * ring;
        o[1] += fix[1]! * ring;
      }
      if (f < 0.72) {
        // Abdomen. Más músculo, además del relieve: el bajo vientre más plano, los oblicuos sobre la cadera más llenos
        // y la cintura (arriba del ombligo) más fina, así se marca de frente; menos músculo, al revés: vientre más blando
        // y cintura sin marcar.
        const fade = smoothstep(0.455, 0.5, f) * (1 - smoothstep(0.66, 0.7, f));
        const side = (c0: number, w: number) => Math.exp(-(((c - c0) / w) ** 2));
        o[2] =
          fade *
          ((F ? 0.006 : 0.0063) * bell(f, 0.565, 0.035, 0.025) * side(0.05, 0.35) -
            // De perfil es lo que se ve: el vientre, largo, del pubis hasta arriba del ombligo.
            (F ? 0.0068 : 0.0066) * fr * fr * fr * bell(f, 0.57, 0.05, 0.055) -
            (F ? 0.0062 : 0.005) * bell(f, 0.64, 0.025, 0.03) * side(-0.05, 0.4));
        // Más grasa: la panza hacia adelante, redonda y centrada en el ombligo, que se apaga de a poco hacia el pubis y
        // hacia el pecho, y los costados (largos, de la cintura hasta la cadera, donde los toma la grasa del muslo).
        o[3] =
          fade *
          ((F ? 0.0092 : 0.0104) * fr * fr * Math.sqrt(fr) * bell(f, 0.6, 0.075, 0.055) +
            (F ? 0.0068 : 0.0074) * bell(f, 0.565, 0.06, 0.035) * side(-0.1, 0.45));
        // La panza pide mucho: solo atrás, con +2 la espalda baja se hundía 2,5 cm. Repartido en costados y espalda (todo
        // menos el frente), la cintura queda más redonda, como pasa con la misma cinta y más panza.
        const ring = fade * (1 - fr * fr * fr) * bell(f, fWaist, 0.045, 0.045);
        o[2] += fix[2]! * ring;
        o[3] += fix[3]! * ring;
      }
    }
    // Glúteos (zona piernas): más músculo los redondea y los sube, más grasa los agranda y los baja un poco. Se apaga
    // de a poco antes de la panza y del pecho: ningún vértice lleva forma de más de dos zonas.
    const back = 1 - fr;
    const g =
      back * back * (F ? 1.15 : 1) * (1 - smoothstep(gf + 0.01, gf + 0.08, f)) * smoothstep(gf - 0.2, gf - 0.08, f);
    o[6] = o[6]! + 0.0062 * g * G2((ax - gx) / 0.07, (f - gf - 0.008) / 0.045);
    o[7] = o[7]! + 0.0085 * g * G2((ax - gx - 0.006) / 0.075, (f - gf + 0.01) / 0.05);
    // El corte tiene que quedar donde el patrón ya vale 0 (el fade llega hasta 0,52): si no, deja un escalón y una
    // raya alrededor de la cadera.
    if (f < 0.52 && f > 0.05) {
      // Piernas, alrededor del eje de cada una: c = 1 adelante; s = 1 hacia afuera, -1 hacia adentro.
      const dx = ax - legCx(y);
      const dz = z - legCz(y);
      const r = Math.sqrt(dx * dx + dz * dz) || 1;
      const c = dz / r;
      const s = dx / r;
      const fade = smoothstep(0.05, 0.086, f) * (1 - smoothstep(0.47, 0.52, f));
      const q = lobe(c, s, QUAD);
      const v = lobe(c, s, ABOVE_KNEE);
      const b = lobe(c, s, BACK);
      const co = lobe(c, s, CALF_OUT);
      const ci = lobe(c, s, CALF_IN);
      // Músculo: cuádriceps adelante y afuera, el lomo de arriba de la rodilla por dentro, isquios atrás y los gemelos.
      o[6] =
        o[6]! +
        fade *
          (0.0066 * q * Math.sqrt(q) * Math.exp(-(((f - 0.375) / 0.065) ** 2)) +
            0.0035 * v * v * v * Math.exp(-(((f - 0.312) / 0.022) ** 2)) +
            0.004 * b * Math.sqrt(b) * Math.exp(-(((f - 0.385) / 0.06) ** 2)) +
            // Los gemelos bajan largo hacia el tendón: con una campana pareja terminaban en un escalón.
            0.0036 * co * co * bell(f, 0.225, 0.06, 0.03) +
            0.004 * ci * ci * bell(f, 0.21, 0.058, 0.028));
      // Grasa: cara interna y externa del muslo, algo adelante y atrás, la rodilla por dentro y la pantorrilla pareja.
      const inner = lobe(c, s, INNER);
      const outer = lobe(c, s, OUTER);
      o[7] =
        o[7]! +
        fade *
          (F ? 0.94 : 1) *
          (0.005 * inner * inner * Math.exp(-(((f - 0.395) / 0.055) ** 2)) +
            // Afuera, largo y repartido: corto y alto quedaba como un bulto debajo de la cadera.
            0.0032 * outer * outer * Math.exp(-(((f - 0.435) / 0.07) ** 2)) +
            0.0028 * lobe(c, s, [1, 0]) * Math.exp(-(((f - 0.37) / 0.06) ** 2)) +
            0.002 * b * Math.exp(-(((f - 0.4) / 0.05) ** 2)) +
            0.0028 * lobe(c, s, KNEE) * Math.exp(-(((f - 0.298) / 0.028) ** 2)) +
            0.0024 * Math.exp(-(((f - 0.19) / 0.05) ** 2)));
    }
  }

  function arm(ax: number, y: number, z: number, o: Float64Array) {
    o.fill(0);
    // Marco del brazo: t a lo largo, l1 hacia afuera y hc hacia adelante, medidos desde el eje (que sigue los huesos).
    const qx = ax - Jx;
    const qy = y - Jy;
    const t = qx * sT - qy * cT;
    const T = armT(t);
    if (T < -0.04 || T > 0.5) return;
    const l1 = qx * cT + qy * sT - armC1(t);
    const hc = z - Jz - armC2(t);
    const r = Math.sqrt(l1 * l1 + hc * hc) || 1;
    const c = hc / r;
    const s = l1 / r;
    // Se apaga antes de la muñeca: la mano no lleva forma.
    const fade = aW * smoothstep(-0.04, 0, T) * (1 - smoothstep(0.44, 0.5, T));
    const lat = lobe(c, s, LATERAL);
    const df = lobe(c, s, DELT_FRONT);
    const db = lobe(c, s, DELT_BACK);
    const bi = lobe(c, s, BICEPS);
    const tr = lobe(c, s, TRICEPS);
    // Músculo: deltoides redondo (afuera, adelante y atrás), el surco donde termina, bíceps con pico adelante y
    // adentro, tríceps atrás y afuera, y el antebrazo lleno cerca del codo. El codo y la muñeca no crecen. La espalda se
    // mide con el contorno a la altura del deltoides: lo que el deltoides crece ahí, el calibrador lo saca achicando los
    // hombros (y el brazo entero se metía). Por eso el deltoides crece debajo de esa altura: en el cuerpo escaneado el
    // hombro es más ancho justo ahí, y con el brazo abierto (cadera ancha) la altura de la cinta cae más abajo en el
    // brazo, así que la campana va más abajo y más corta hacia arriba que en la referencia.
    o[4] =
      fade *
      (0.0068 * lat * bell(T, 0.105, 0.034, 0.035) +
        0.0025 * df * df * bell(T, 0.105, 0.03, 0.035) +
        0.0025 * db * db * bell(T, 0.105, 0.03, 0.035) -
        0.0016 * lat * lat * lat * Math.exp(-(((T - 0.142) / 0.02) ** 2)) +
        0.0055 * bi * bi * Math.sqrt(bi) * Math.exp(-(((T - 0.19) / 0.045) ** 2)) +
        0.0045 * tr * tr * Math.exp(-(((T - 0.14) / 0.05) ** 2)) +
        0.004 * lobe(c, s, FOREARM) * Math.exp(-(((T - 0.365) / 0.045) ** 2)));
    // Grasa: la parte de atrás del brazo cuelga (un poco hacia adentro), el arranque junto a la axila se llena, y el
    // surco del deltoides, el codo y el antebrazo se rellenan. El bíceps se mide: en su anillo la grasa no suma, solo
    // pasa de adelante a atrás (ab² - 0,375 da 0 alrededor).
    const ab = lobe(c, s, ARM_BACK);
    const ap = lobe(c, s, ARMPIT);
    o[5] =
      fade *
      (0.011 * (ab * ab - 0.375) * bell(T, 0.17, 0.065, 0.075) +
        0.0065 * ap * ap * bell(T, 0.09, 0.04, 0.06) +
        0.0018 * lat * lat * lat * Math.exp(-(((T - 0.138) / 0.02) ** 2)) +
        0.003 * Math.exp(-(((T - 0.3) / 0.035) ** 2)) +
        0.002 * Math.exp(-(((T - 0.37) / 0.05) ** 2)));
  }

  return { trunk, arm };
}

/**
 * "Más partes": un nivel (+1) de cada parte en un punto del tronco o de las piernas. o = [glúteos, cadera, pantorrillas,
 * busto]. Ninguna tiene medida propia: glúteos, cadera y pantorrillas cambian el volumen y nada las devuelve. El busto
 * vale 0 acá: lo corre su propio campo (bustField) y cae sobre la cinta del pecho, que sí se mide, así que lleva un
 * lóbulo de costados y espalda (bustLobe, ver bustLobes): con más busto el tórax queda algo más angosto con el mismo
 * contorno. Exportada para el test de continuidad.
 */
export function extraPatterns(geo: ShapeGeometry): Fn {
  const { F: FY, torsoCz, legCx, legCz } = geo;
  const F = geo.female;
  const [gx, gf] = [geo.glute[0], FY(geo.glute[1])];
  const OUT = dir(90);
  const CALF_OUT = dir(140);
  const CALF_IN = dir(-140);
  return (ax, y, z, o) => {
    o.fill(0);
    const f = FY(y);
    if (f < 0.05 || f > 0.84) return;
    // Alrededor del tronco, como en shapePatterns: c = 1 adelante, -1 atrás.
    const tz = z - torsoCz(y);
    const c = tz / (Math.sqrt(ax * ax + tz * tz) || 1);
    const fr = 0.5 * (1 + c);
    // Glúteos: el volumen de atrás, centrado en su punto más saliente y un poco hacia abajo (donde cae el pliegue),
    // que se apaga antes de la panza y a mitad del muslo. De perfil es donde se ve. Con 10,5 mm por nivel, de -2 a +2
    // el perfil cambiaba unos 3,5 cm y entre un nivel y el siguiente casi no se distinguía.
    const back = 1 - fr;
    o[0] =
      (F ? 0.0135 : 0.0115) *
      back *
      back *
      (1 - smoothstep(gf + 0.02, gf + 0.09, f)) *
      smoothstep(gf - 0.17, gf - 0.07, f) *
      G2((ax - gx) / 0.075, (f - gf + 0.012) / 0.05);
    // Alrededor de cada pierna (el eje queda fijo de la entrepierna para arriba): s = 1 hacia afuera.
    const lx = ax - legCx(y);
    const lz = z - legCz(y);
    const r = Math.sqrt(lx * lx + lz * lz) || 1;
    const lc = lz / r;
    const ls = lx / r;
    // Cadera: el costado de la pelvis, más ancho apenas arriba de la entrepierna, que se apaga hacia la cintura y de a
    // poco hacia el muslo. Centrada más abajo (0,49) el +2 se leía como "pantalón de montar" en el muslo. De frente es
    // donde se ve; el frente y la espalda del medio casi no se mueven.
    const out = lobe(lc, ls, OUT);
    o[1] = (F ? 0.0075 : 0.006) * out * out * bell(f, 0.505, 0.065, 0.05);
    // Pantorrillas: los gemelos, más atrás y a los costados que adelante (la canilla casi no cambia), del tendón a
    // debajo de la rodilla.
    if (f < 0.32) {
      const calf = Math.max(lobe(lc, ls, CALF_OUT) ** 2, lobe(lc, ls, CALF_IN) ** 2);
      o[2] = 0.0058 * (0.2 + 0.8 * calf) * bell(f, 0.215, 0.058, 0.034);
    }
    // El busto (o[3]) queda en 0: lo corre su propio campo (bustField).
  };
}

/** Forma del lóbulo del busto en un punto: los costados y la espalda a la altura de la cinta del pecho (0 adelante). */
export function bustLobe(geo: ShapeGeometry): (ax: number, y: number, z: number) => number {
  const fChest = geo.F(geo.yChest);
  return (ax, y, z) => {
    if (!geo.female) return 0;
    const f = geo.F(y);
    if (f < 0.6 || f > 0.84) return 0;
    const tz = z - geo.torsoCz(y);
    const fr = 0.5 * (1 + tz / (Math.sqrt(ax * ax + tz * tz) || 1));
    const ring = (1 - fr * fr * fr) * (1 - 0.75 * (1 - fr) ** 4);
    return (1 - smoothstep(0.8, 0.84, f)) * ring * bell(f, fChest, 0.03, 0.03);
  };
}

/**
 * Cuánto lóbulo de atrás deja a cada patrón de pecho y abdomen, y al busto, sin cambiar el perímetro de su cinta. Se
 * mide sobre el propio anillo de la plantilla, corriendo sus vértices como lo hace la deformación (es lineal: dos
 * medidas por patrón).
 */
function ringFix(inp: Inputs): Float64Array {
  const { X, Y, Z } = inp;
  // Un lóbulo de 1 mm: chico, para que el perímetro siga siendo lineal en él.
  const U = 0.001;
  const o = new Float64Array(8);
  const fix = new Float64Array(4);
  const solve = (ring: 'chest' | 'waist', i: number, plain: Fn, unit: Fn, k: number) => {
    const base = inp.ringPerimeter(ring, () => 0);
    const grow = (fn: Fn) =>
      inp.ringPerimeter(ring, (v) => {
        fn(X[v]!, Y[v]!, Z[v]!, o);
        return o[k]!;
      }) - base;
    const a = grow(plain);
    const b = grow(unit);
    fix[i] = b !== a ? (-a * U) / (b - a) : 0;
  };
  const plain = shapePatterns(inp.geo).trunk;
  const unit = shapePatterns(inp.geo, [U, U, U, U]).trunk;
  for (let i = 0; i < 4; i++) solve(i < 2 ? 'chest' : 'waist', i, plain, unit, i);
  return fix;
}

/**
 * El desplazamiento del busto de un vértice (x del lado de x >= 0, y, z) en un nivel, en `out`: lineal de 0 a +2 y de
 * 0 a -2 (como una forma de mezcla), y sigue la misma recta más allá.
 */
export function bustOffset(field: Float32Array, v: number, level: number, out: Float64Array): void {
  const e = BUST_STRIDE * v + (level < 0 ? 3 : 0);
  const s = Math.abs(level);
  out[0] = s * field[e]!;
  out[1] = s * field[e + 1]!;
  out[2] = s * field[e + 2]!;
}

/** ~x hasta 0,85 y de ahí se aplana suave (C1) hasta 1 en 1,15. */
const softClamp = (x: number) => {
  if (x < 0.85) return x;
  const u = Math.min(1, (x - 0.85) / 0.3);
  return 0.85 + 0.3 * (u - 0.5 * u * u);
};

/**
 * Campo del busto (BUST_STRIDE por vértice, ver BUST_PUSH y siguientes): la mitad de lo que se corre cada vértice de la
 * plantilla para llegar a la forma de +2, y la mitad para la de -2 (ver bustOffset). En la figura masculina, todo 0.
 */
function* bustField(inp: Inputs): Generator<void, Float32Array> {
  const { geo, nv, X, Y, Z, WA, N0, adj } = inp;
  const out = new Float32Array(nv * BUST_STRIDE);
  const wall = geo.bustWall;
  if (!geo.female || !wall) return out;
  const [bx, by] = geo.bust;
  const h = new Float32Array(nv);
  let hmax = 0;
  for (let v = 0; v < nv; v++) {
    h[v] = WA[v]! < 0.5 ? bustHeight(wall, X[v]!, Y[v]!, Z[v]!) : 0;
    hmax = Math.max(hmax, h[v]!);
  }
  if (hmax === 0) return out;
  // Solo alrededor del busto, con margen para lo que se extiende al alisar.
  const region: number[] = [];
  for (let v = 0; v < nv; v++) {
    const dy = Y[v]! - by;
    if (X[v]! < 0.28 && dy > -0.25 && dy < 0.12 && WA[v]! < 1) region.push(v);
  }
  const { start, nbr } = adj;
  // Dirección alrededor de la punta: c = 1 hacia abajo, -1 hacia arriba (suavizada: en la punta no hay dirección).
  const around = (v: number) => {
    const dx = X[v]! - bx;
    const dy = Y[v]! - by;
    return -dy / Math.sqrt(dx * dx + dy * dy + 0.0004);
  };
  // Un nivel positivo antes de alisar (x, y, z, una componente detrás de otra).
  let a = new Float32Array(3 * nv);
  const [rd, ru] = BUST_INFLATE_R;
  for (const v of region) {
    const t = h[v]! / hmax;
    if (t <= 0) continue;
    const dx = X[v]! - bx;
    const c = around(v);
    const sat = BUST_SAT + (BUST_SAT_UP - BUST_SAT) * Math.max(0, -c);
    const push = softClamp(t / sat) * (1 - 0.45 * smootherstep(0, 0.07, dx));
    const iy = Y[v]! - by + BUST_INFLATE_DY;
    const r = iy > 0 ? ru : rd;
    const dn = BUST_INFLATE * Math.exp(-(dx * dx) / (2 * rd * rd) - (iy * iy) / (2 * r * r));
    // El inflado, sin su parte hacia adelante (de eso se ocupa el empuje).
    a[v] = dn * N0[3 * v]!;
    a[nv + v] = dn * N0[3 * v + 1]! - BUST_DROP * t * Math.sqrt(t) * (0.5 + 0.5 * Math.max(0, c));
    a[2 * nv + v] = BUST_PUSH * push + dn * (N0[3 * v + 2]! - 1);
  }
  yield;
  // Alisado: la misma cuenta que diffuse, solo en la región (afuera vale 0).
  let b = new Float32Array(3 * nv);
  for (let pass = 0; pass < BUST_SMOOTH; pass++) {
    for (const v of region) {
      const s = start[v]!;
      const e = start[v + 1]!;
      for (let k = 0; k < 3; k++) {
        const o = k * nv;
        let sum = 0;
        for (let i = s; i < e; i++) sum += a[o + nbr[i]!]!;
        b[o + v] = e > s ? 0.5 * (a[o + v]! + sum / (e - s)) : a[o + v]!;
      }
    }
    [a, b] = [b, a];
    if (pass % 20 === 19) yield;
  }
  // Las formas de +2 y -2. Ni el brazo, ni la línea del medio (la franja del esternón queda plana), ni el borde de arriba
  // de la región. Arriba de la punta, casi nada en y: lo alto del busto cae en la franja donde se mide la espalda, el
  // calibrador la mide con la mitad del busto (ver BUST_KEEP en mannequin.ts) y correrla en altura cambiaba ese corte.
  const P0 = new Float32Array(3 * nv);
  for (let v = 0; v < nv; v++) P0.set([X[v]!, Y[v]!, Z[v]!], 3 * v);
  const plus = P0.slice();
  const minus = P0.slice();
  // Dónde se rellena: todo alrededor de la punta menos justo arriba (el polo de arriba queda recto o apenas cóncavo),
  // lejos de la línea del medio (no se junta con el otro lado) y del brazo.
  const fillW = new Float32Array(nv);
  for (const v of region) {
    const dy = Y[v]! - by;
    const keep = (1 - WA[v]!) * smootherstep(0, 0.06, X[v]!) * (1 - smootherstep(0.07, 0.12, dy));
    plus[3 * v] = X[v]! + 2 * keep * a[v]!;
    plus[3 * v + 1] = Y[v]! + 2 * keep * (1 - smootherstep(0.025, 0.065, dy)) * a[nv + v]!;
    plus[3 * v + 2] = Z[v]! + 2 * keep * a[2 * nv + v]!;
    minus[3 * v + 2] = Z[v]! - 2 * keep * BUST_SHRINK * h[v]!;
    fillW[v] =
      (1 - WA[v]!) *
      smootherstep(0.025, 0.045, X[v]!) *
      smootherstep(-1.1, -0.2, around(v)) *
      (1 - smootherstep(0.11, 0.15, Math.hypot(X[v]! - bx, dy)));
  }
  // Media de (vecino - vértice) de v en P, y la media de los cuadrados de esas aristas.
  const L = new Float64Array(4);
  const lap = (P: Float32Array, v: number) => {
    const s = start[v]!;
    const n = start[v + 1]! - s;
    L.fill(0);
    for (let i = s; i < s + n; i++) {
      const u = 3 * nbr[i]!;
      const ux = P[u]! - P[3 * v]!;
      const uy = P[u + 1]! - P[3 * v + 1]!;
      const uz = P[u + 2]! - P[3 * v + 2]!;
      L[0] = L[0]! + ux / n;
      L[1] = L[1]! + uy / n;
      L[2] = L[2]! + uz / n;
      L[3] = L[3]! + (ux * ux + uy * uy + uz * uz) / n;
    }
  };
  // El surco de la malla: donde la plantilla ya es cóncava (curvatura media de más de ~2,5 /m), con sus vecinos.
  const seam = new Uint8Array(nv);
  for (const v of region) {
    if (fillW[v]! <= 0 || start[v + 1] === start[v]) continue;
    lap(P0, v);
    if (L[0]! * N0[3 * v]! + L[1]! * N0[3 * v + 1]! + L[2]! * N0[3 * v + 2]! > 2.5 * L[3]!) {
      seam[v] = 1;
      for (let i = start[v]!; i < start[v + 1]!; i++) seam[nbr[i]!] = 1;
    }
  }
  // Relleno: cada pasada corre a lo largo de la normal la mitad de lo cóncavo que está el vértice (cero si es convexo) y,
  // en el surco, también lo acerca a sus vecinos (el labio de al lado del surco no es cóncavo y se veía como una raya).
  const Q = new Float32Array(3 * nv);
  function* fill(P: Float32Array, seamRate: number) {
    Q.set(P);
    for (let pass = 0; pass < BUST_FILL; pass++) {
      for (const v of region) {
        const w = fillW[v]!;
        if (w <= 0 || start[v + 1] === start[v]) continue;
        lap(P, v);
        const f = 0.5 * w * Math.max(0, L[0]! * N0[3 * v]! + L[1]! * N0[3 * v + 1]! + L[2]! * N0[3 * v + 2]!);
        const g = seamRate * w * seam[v]!;
        for (let k = 0; k < 3; k++) Q[3 * v + k] = P[3 * v + k]! + f * N0[3 * v + k]! + g * L[k]!;
      }
      for (const v of region) for (let k = 0; k < 3; k++) P[3 * v + k] = Q[3 * v + k]!;
      if (pass % 20 === 19) yield;
    }
  }
  yield* fill(plus, BUST_SEAM);
  // En -2 el surco no se alisa: corría el pliegue de un cuerpo pesado 2 cm hacia arriba.
  yield* fill(minus, 0);
  for (const v of region) {
    for (let k = 0; k < 3; k++) {
      out[BUST_STRIDE * v + k] = 0.5 * (plus[3 * v + k]! - P0[3 * v + k]!);
      out[BUST_STRIDE * v + 3 + k] = 0.5 * (minus[3 * v + k]! - P0[3 * v + k]!);
    }
  }
  return out;
}

/**
 * El lóbulo del busto para cada nivel entero de -2 a 2 (ver ShapeData.bustLobes): el que deja la cinta del pecho de la
 * plantilla con el mismo perímetro, por secante (el perímetro no es lineal en un lóbulo de varios centímetros). Sin
 * busto (la figura masculina) todo da 0.
 */
function bustLobes(inp: Inputs, field: Float32Array): Float64Array {
  const { X, Y, Z } = inp;
  const lobe = bustLobe(inp.geo);
  const ring = new Float32Array(X.length);
  for (const v of inp.ringVerts('chest')) ring[v] = lobe(X[v]!, Y[v]!, Z[v]!);
  const base = inp.ringPerimeter('chest', () => 0);
  const out = new Float64Array(5);
  for (let level = -2; level <= 2; level++) {
    // El busto se corre con su campo (x, y, z) y el lóbulo a lo largo de la normal, como en la deformación.
    const grow = (k: number) =>
      inp.ringPerimeter(
        'chest',
        (v) => k * ring[v]!,
        (v, o) => bustOffset(field, v, level, o),
      ) - base;
    let k0 = 0;
    let g0 = grow(0);
    let k1 = 0.001;
    let g1 = grow(k1);
    for (let i = 0; i < 6 && g1 !== g0 && Math.abs(g1) > 1e-6; i++) {
      const k2 = k1 - (g1 * (k1 - k0)) / (g1 - g0);
      k0 = k1;
      g0 = g1;
      k1 = k2;
      g1 = grow(k1);
    }
    out[level + 2] = level === 0 ? 0 : k1;
  }
  return out;
}

/** Lóbulo del busto (m) para un nivel cualquiera: interpolado entre los niveles enteros, acotado de -2 a 2. */
export function bustLobeAt(lobes: Float64Array, level: number): number {
  const p = Math.min(4, Math.max(0, level + 2));
  const i = Math.min(3, Math.floor(p));
  return lobes[i]! + (lobes[i + 1]! - lobes[i]!) * (p - i);
}

// Generador: cada `yield` es un punto donde el armado en tandas puede soltar el hilo.
export function* buildShapeFields(inp: Inputs): Generator<void, ShapeData> {
  const { geo, nv, skip, X, Y, Z, WA, N0, hw, yMin, yMax } = inp;
  const HWN = hw.length;
  const fix = ringFix(inp);
  yield;
  const bust = yield* bustField(inp);
  const lobes = bustLobes(inp, bust);
  yield;
  const { trunk, arm } = shapePatterns(geo, fix);
  const extra = extraPatterns(geo);
  const lobe = bustLobe(geo);
  const hb = new Float32Array(nv);
  const zi = new Uint8Array(nv * 2).fill(NO_ZONE);
  const hm = new Float32Array(nv * 2);
  const hf = new Float32Array(nv * 2);
  const rz = new Float32Array(nv * 3);
  const side = new Float32Array(HWN * 8);
  const hx = new Float32Array(nv * SHAPE_EXTRAS);
  const sideX = new Float32Array(HWN * SHAPE_EXTRAS);
  let overflow = 0;
  const tv = new Float64Array(8);
  const av = new Float64Array(8);
  const xv = new Float64Array(SHAPE_EXTRAS);
  const binOf = (y: number) => Math.min(HWN - 1, Math.max(0, Math.round(((y - yMin) / (yMax - yMin)) * (HWN - 1))));
  for (let v = 0; v < nv; v++) {
    if ((v & 1023) === 1023) yield;
    if (skip[v]) continue;
    const ax = X[v]!;
    const y = Y[v]!;
    const z = Z[v]!;
    const wa = WA[v]!;
    const f = geo.F(y);
    // "Más partes": son del tronco y las piernas; en el hombro se apagan con el peso "brazo".
    if (wa < 1) {
      extra(ax, y, z, xv);
      const n0 = N0[3 * v]!;
      const bin = binOf(y);
      const outer = wa < 0.3 && ax > hw[bin]! - 0.015;
      for (let k = 0; k < SHAPE_EXTRAS; k++) {
        const d = (1 - wa) * xv[k]!;
        hx[SHAPE_EXTRAS * v + k] = d;
        const o = bin * SHAPE_EXTRAS + k;
        if (outer && Math.abs(d * n0) > Math.abs(sideX[o]!)) sideX[o] = d * n0;
      }
      hb[v] = (1 - wa) * lobe(ax, y, z);
    }
    // Relieve: el de arriba del pliegue del pecho es del pecho, el de debajo de la ingle es de las piernas.
    const up = smoothstep(0.668, 0.69, f);
    const low = 1 - smoothstep(0.462, 0.5, f);
    rz[3 * v] = up * (1 - smoothstep(0.8, 0.845, f));
    rz[3 * v + 1] = (1 - up) * (1 - low);
    rz[3 * v + 2] = low;
    if (wa < 1) trunk(ax, y, z, tv);
    else tv.fill(0);
    if (wa > 0) arm(ax, y, z, av);
    else av.fill(0);
    const n0 = N0[3 * v]!;
    let slot = 0;
    for (let zone = 0; zone < SHAPE_ZONES; zone++) {
      const m = (1 - wa) * tv[2 * zone]! + wa * av[2 * zone]!;
      const fat = (1 - wa) * tv[2 * zone + 1]! + wa * av[2 * zone + 1]!;
      if (Math.abs(m) < 1e-7 && Math.abs(fat) < 1e-7) continue;
      if (slot === 2) {
        overflow++;
        break;
      }
      const s = 2 * v + slot;
      zi[s] = zone;
      hm[s] = m;
      hf[s] = fat;
      slot++;
      // Costado del tronco (lo que mira el brazo para no atravesarlo): cuánto se corre hacia afuera por nivel.
      if (wa < 0.3) {
        const bin = binOf(y);
        if (ax > hw[bin]! - 0.015) {
          for (const [i, d] of [
            [2 * zone, m * n0],
            [2 * zone + 1, fat * n0],
          ] as const) {
            const o = bin * 8 + i;
            if (Math.abs(d) > Math.abs(side[o]!)) side[o] = d;
          }
        }
      }
    }
  }
  return { zi, hm, hf, rz, side, overflow, fix, bustLobes: lobes, hb, bust, hx, sideX };
}
