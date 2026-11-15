// Forma por zona del maniquí: más o menos músculo y grasa en pecho, abdomen, brazos y piernas (BodyShape, de -2 a 2).
// Sin DOM y sin three. Unidades: metros, en la plantilla (eje Y hacia arriba, el cuerpo mira a +Z, x >= 0).
//
// Cada zona tiene dos patrones, uno de músculo y uno de grasa: cuánto se corre la superficie a lo largo de su normal por
// cada nivel. Son trazos de escultor, no anatomía: dónde se llena la forma cuando hay más músculo (pectoral, deltoides,
// bíceps, cuádriceps, gemelos) y dónde se redondea cuando hay más grasa (panza hacia adelante, costados, parte de
// atrás del brazo, muslos y rodillas). Se calculan una vez al armar la plantilla, con cómo cambia la normal (el
// sombreado de la forma nueva); al deformar solo se suman, multiplicados por el nivel de cada zona.
// Además, el nivel corre el "soft" del relieve muscular de la zona (ver apply en mannequin.ts): más músculo o menos grasa
// lo marcan, menos músculo o más grasa lo suavizan.
//
// Pecho y cintura se miden: lo que un patrón suma al perímetro a la altura de la cinta, el calibrador lo saca achicando
// toda la región (en un cuerpo con panza, casi todo del frente). Así la grasa del abdomen dejaba la panza como una
// pantalla de lámpara (el bajo vientre se hundía debajo) y la del pecho lo aplanaba arriba. Por eso cada patrón de
// pecho y abdomen lleva un lóbulo atrás, a la altura de su cinta, que devuelve ese perímetro (ver ringFix).
import { LEVELS, smoothstep, type Spec } from './mannequin-sdf';

/** Orden de las zonas en los arrays: el mismo que BODY_ZONES. */
export const SHAPE_ZONES = 4;
/** Casillero vacío: apunta a un nivel que siempre vale 0. */
export const NO_ZONE = 4;

export type ShapeData = {
  /** Dos casilleros por vértice (ninguno toca más de dos zonas): zona de cada uno (NO_ZONE = vacío). */
  zi: Uint8Array;
  /** Desplazamiento por nivel a lo largo de la normal de la plantilla (m): músculo y grasa, por casillero. */
  hm: Float32Array;
  hf: Float32Array;
  /** Cambio de la normal por nivel (xyz por casillero): menos el gradiente del desplazamiento sobre la superficie. */
  nm: Float32Array;
  nf: Float32Array;
  /** Cuánto del relieve muscular de cada vértice es de pecho, abdomen y piernas (el brazo no tiene relieve). */
  rz: Float32Array;
  /** Su derivada con la altura (1/m): solo depende de y. */
  rzd: Float32Array;
  /** Por franja de altura (las de `hw`) y zona: cuánto crece hacia afuera el costado por nivel (músculo, grasa). */
  side: Float32Array;
  /** Vértices que tocaban más de dos zonas (debería ser 0: el autochequeo lo avisa). */
  overflow: number;
  /** Lóbulo que devuelve el perímetro de cada patrón de pecho y abdomen (ringFix, m por nivel): el autochequeo lo acota. */
  fix: Float64Array;
};

type Fn = (ax: number, y: number, z: number, o: Float64Array) => void;
type Inputs = {
  sp: Spec;
  nvBody: number;
  nv: number;
  X: Float32Array;
  Y: Float32Array;
  Z: Float32Array;
  WA: Float32Array;
  GW: Float32Array;
  N0: Float32Array;
  hw: Float32Array;
  yMin: number;
  yMax: number;
  torsoCz: (y: number) => number;
  legCx: (y: number) => number;
  legCz: (y: number) => number;
  czAt: (t: number) => number;
};

const G2 = (u: number, v: number) => Math.exp(-u * u - v * v);
/** Derivada de smoothstep(a, b, x) con x. */
const dSmooth = (a: number, b: number, x: number) => {
  const t = (x - a) / (b - a);
  return t <= 0 || t >= 1 ? 0 : (6 * t * (1 - t)) / (b - a);
};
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
export function shapePatterns(
  inp: Pick<Inputs, 'sp' | 'torsoCz' | 'legCx' | 'legCz' | 'czAt'>,
  fix: ArrayLike<number> = [0, 0, 0, 0],
): {
  trunk: Fn;
  arm: Fn;
} {
  const { sp, torsoCz, legCx, legCz, czAt } = inp;
  const F = sp.female;
  const H = sp.H;
  const [Jx, Jy, Jz] = sp.J;
  const sT = Math.sin(sp.thetaT);
  const cT = Math.cos(sp.thetaT);
  const aL = F ? 0.93 : 1;
  const aW = F ? 0.84 : 1;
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
    const f = y / H;
    if (f > 0.44) {
      // Tronco: c = 1 adelante, 0 al costado, -1 atrás (solo depende de |x|: simétrico y sin quiebre en el medio).
      const dz = z - torsoCz(y);
      const c = dz / (Math.sqrt(ax * ax + dz * dz) || 1);
      const fr = 0.5 * (1 + c);
      const fr15 = fr * Math.sqrt(fr);
      // El lóbulo que devuelve el perímetro: repartido en los costados y atrás, nada adelante. Solo atrás (bk²), con
      // +2 la espalda alta se hundía 7 a 13 mm en la columna.
      const bk = 1 - fr * fr * fr;
      if (f > 0.58) {
        // Pecho. Hombre: más músculo llena el pectoral (abajo, donde se marca su borde, y arriba, bajo la clavícula);
        // más grasa redondea y ablanda la parte de abajo y el costado hacia la axila. Mujer: más músculo levanta el
        // busto (llena arriba, desde la parte alta del busto hasta la clavícula, y lo recoge abajo); más grasa lo agranda,
        // más abajo que arriba, como cae un busto más lleno.
        const fade = 1 - smoothstep(0.8, 0.84, f);
        if (F) {
          // Con 6 y 6,6 mm por nivel, de perfil en el celular los cinco niveles casi no se distinguían.
          o[0] =
            fade *
            fr15 *
            (0.0078 * G2((ax - 0.062) / 0.058, (f - 0.752) / 0.03) -
              0.0045 * G2((ax - 0.072) / 0.048, (f - 0.688) / 0.02));
          o[1] =
            fade *
            (0.0092 * fr15 * Math.exp(-(((ax - 0.07) / 0.055) ** 2)) * bell(f, 0.703, 0.03, 0.032) +
              0.003 * G2((f - 0.715) / 0.035, (c - 0.2) / 0.35));
        } else {
          // El músculo llena todo el pectoral, más arriba y hacia afuera que la placa del relieve (que ya marca el borde).
          o[0] =
            fade *
            fr15 *
            (0.0032 * G2((ax - 0.085) / 0.055, (f - 0.735) / 0.032) +
              0.0022 * G2((ax - 0.065) / 0.05, (f - 0.775) / 0.022));
          // La grasa: un volumen blando y redondo que cae sobre el borde de abajo (el relieve se suaviza, no se borra).
          o[1] =
            fade *
            (0.0056 * fr15 * Math.exp(-(((ax - 0.085) / 0.06) ** 2)) * bell(f, 0.705, 0.026, 0.035) +
              0.0026 * G2((f - 0.72) / 0.035, (c - 0.25) / 0.35));
        }
        // Sobre la columna, la mitad: con el busto de la mujer más grande, en un cuerpo pesado la espalda se corría 4,7 mm
        // por nivel; lo lleva más el costado del tórax (el mismo contorno con más busto es un tórax más angosto).
        const ring = fade * bk * (1 - 0.5 * (1 - fr) ** 4) * bell(f, LEVELS.chest, 0.03, 0.03);
        o[0] += fix[0]! * ring;
        o[1] += fix[1]! * ring;
      }
      if (f < 0.72) {
        // Abdomen. Más músculo, además del relieve: el bajo vientre más plano, los oblicuos sobre la cadera más llenos
        // y la cintura (arriba del ombligo) más fina, así se marca de frente; menos músculo, al revés: vientre más blando
        // y cintura sin marcar. En la mujer, que casi no tiene relieve, es lo único que se ve: con menos, en el tamaño
        // del celular los cinco niveles salían iguales.
        const fade = smoothstep(0.455, 0.5, f) * (1 - smoothstep(0.66, 0.7, f));
        const side = (c0: number, w: number) => Math.exp(-(((c - c0) / w) ** 2));
        o[2] =
          fade *
          ((F ? 0.006 : 0.0055) * bell(f, 0.565, 0.035, 0.025) * side(0.05, 0.35) -
            // De perfil es lo que se ve: el vientre, largo, del pubis hasta arriba del ombligo. Corto y hondo, en la
            // mujer el bajo vientre quedaba hundido con +2 y con un borde abajo.
            (F ? 0.0068 : 0.0066) * fr * fr * fr * bell(f, 0.57, 0.05, 0.055) -
            (F ? 0.0062 : 0.005) * bell(f, 0.64, 0.025, 0.03) * side(-0.05, 0.4));
        // Más grasa: la panza hacia adelante, redonda y centrada en el ombligo, que se apaga de a poco hacia el pubis y
        // hacia el pecho (corta o más abajo, en un cuerpo con panza quedaba como otra panza pegada encima, con borde
        // abajo), y los costados.
        o[3] =
          fade *
          ((F ? 0.0092 : 0.0104) * fr * fr * Math.sqrt(fr) * bell(f, 0.6, 0.075, 0.055) +
            // Costados: largos, de la cintura hasta la cadera, donde los toma la grasa del muslo. Cortos, o con un hueco
            // entre los dos, quedaban como bultos y la cadera hacía esquina.
            (F ? 0.0068 : 0.006) * bell(f, 0.565, 0.06, 0.035) * side(-0.1, 0.45));
        // La panza pide mucho: solo atrás, con +2 la espalda baja se hundía 2,5 cm. Repartido en costados y espalda (todo
        // menos el frente), la cintura queda más redonda, como pasa con la misma cinta y más panza.
        const ring = fade * (1 - fr * fr * fr) * bell(f, LEVELS.waist, 0.045, 0.045);
        o[2] += fix[2]! * ring;
        o[3] += fix[3]! * ring;
      }
    }
    // El corte tiene que quedar donde el patrón ya vale 0 (el fade llega hasta 0,52): si no, deja un escalón y una
    // raya de normales rotas alrededor de la cadera.
    if (f < 0.52 && y > 0.09) {
      // Piernas, alrededor del eje de cada una: c = 1 adelante; s = 1 hacia afuera, -1 hacia adentro.
      const dx = ax - legCx(y);
      const dz = z - legCz(y);
      const r = Math.sqrt(dx * dx + dz * dz) || 1;
      const c = dz / r;
      const s = dx / r;
      const fade = smoothstep(0.09, 0.15, y) * (1 - smoothstep(0.47, 0.52, f));
      const q = lobe(c, s, QUAD);
      const v = lobe(c, s, ABOVE_KNEE);
      const b = lobe(c, s, BACK);
      const co = lobe(c, s, CALF_OUT);
      const ci = lobe(c, s, CALF_IN);
      // Músculo: cuádriceps adelante y afuera, el lomo de arriba de la rodilla por dentro, isquios atrás y los gemelos.
      o[6] =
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
        fade *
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
    // Marco del brazo (el de mannequin-sdf.ts): t a lo largo, l1 hacia afuera, hc hacia adelante desde el eje curvo.
    const qx = ax - Jx;
    const qy = y - Jy;
    const t = qx * sT - qy * cT;
    const T = t / aL;
    if (T < -0.04 || T > 0.5) return;
    const l1 = qx * cT + qy * sT;
    const hc = z - Jz - czAt(t);
    const r = Math.sqrt(l1 * l1 + hc * hc) || 1;
    const c = hc / r;
    const s = l1 / r;
    // Se apaga antes de la muñeca: la mano es otra pieza y no lleva forma.
    const fade = aW * smoothstep(-0.04, 0, T) * (1 - smoothstep(0.44, 0.5, T));
    const lat = lobe(c, s, LATERAL);
    const df = lobe(c, s, DELT_FRONT);
    const db = lobe(c, s, DELT_BACK);
    const bi = lobe(c, s, BICEPS);
    const tr = lobe(c, s, TRICEPS);
    // Músculo: deltoides redondo (afuera, adelante y atrás), el surco donde termina, bíceps con pico adelante y
    // adentro, tríceps atrás y afuera, y el antebrazo lleno cerca del codo. El codo y la muñeca no crecen: con el
    // calibrador quedan más finos. La espalda se mide con el contorno a la altura del deltoides (T ~0,04): lo que el
    // deltoides crece ahí, el calibrador lo saca achicando los hombros (con el pico ahí, +2 metía el brazo 1 cm). Por
    // eso el deltoides crece debajo de esa altura.
    o[4] =
      fade *
      (0.0055 * lat * bell(T, 0.082, 0.031, 0.042) +
        0.0025 * df * df * bell(T, 0.085, 0.026, 0.04) +
        0.0025 * db * db * bell(T, 0.085, 0.026, 0.04) -
        0.0016 * lat * lat * lat * Math.exp(-(((T - 0.142) / 0.02) ** 2)) +
        0.0055 * bi * bi * Math.sqrt(bi) * Math.exp(-(((T - 0.19) / 0.045) ** 2)) +
        0.0045 * tr * tr * Math.exp(-(((T - 0.14) / 0.05) ** 2)) +
        0.004 * lobe(c, s, FOREARM) * Math.exp(-(((T - 0.365) / 0.045) ** 2)));
    // Grasa: la parte de atrás del brazo cuelga (un poco hacia adentro), el arranque junto a la axila se llena, y el
    // surco del deltoides, el codo y el antebrazo se rellenan. El bíceps se mide: en su anillo la grasa no suma, solo
    // pasa de adelante a atrás (ab² - 0,375 da 0 alrededor). Si sumaba, el calibrador lo sacaba de todo el brazo (y a
    // medias del hombro): con +2 el brazo se afinaba arriba en vez de engordar y cada nivel se notaba menos que el anterior.
    const ab = lobe(c, s, ARM_BACK);
    const ap = lobe(c, s, ARMPIT);
    o[5] =
      fade *
      (0.011 * (ab * ab - 0.375) * bell(T, 0.17, 0.065, 0.075) +
        // Más arriba, donde el brazo se funde con el tronco, dejaba un brillo en el pliegue de atrás de la axila.
        0.0065 * ap * ap * bell(T, 0.09, 0.04, 0.06) +
        0.0018 * lat * lat * lat * Math.exp(-(((T - 0.138) / 0.02) ** 2)) +
        0.003 * Math.exp(-(((T - 0.3) / 0.035) ** 2)) +
        0.002 * Math.exp(-(((T - 0.37) / 0.05) ** 2)));
  }

  return { trunk, arm };
}

const E = 0.001;

/**
 * Valor y gradiente de los ocho patrones en un punto, con cuatro muestras en tetraedro (como el gradiente del campo en
 * mannequin.ts): el valor es su promedio. En el plano de simetría el gradiente no tiene componente x.
 */
function sample(
  fn: Fn,
  ax: number,
  y: number,
  z: number,
  onPlane: boolean,
  S: Float64Array[],
  val: Float64Array,
  grad: Float64Array,
) {
  fn(ax + E, y - E, z - E, S[0]!);
  fn(Math.abs(ax - E), y - E, z + E, S[1]!);
  fn(Math.abs(ax - E), y + E, z - E, S[2]!);
  fn(ax + E, y + E, z + E, S[3]!);
  const [a, b, c, d] = S as [Float64Array, Float64Array, Float64Array, Float64Array];
  for (let i = 0; i < 8; i++) {
    val[i] = 0.25 * (a[i]! + b[i]! + c[i]! + d[i]!);
    grad[3 * i] = onPlane ? 0 : (a[i]! - b[i]! - c[i]! + d[i]!) / (4 * E);
    grad[3 * i + 1] = (-a[i]! - b[i]! + c[i]! + d[i]!) / (4 * E);
    grad[3 * i + 2] = (-a[i]! + b[i]! - c[i]! + d[i]!) / (4 * E);
  }
}

/**
 * Cuánto cambian los ocho patrones (+1 nivel) el perímetro del tronco a la altura y0: ∫ d dθ alrededor del corte, con θ
 * el ángulo de la normal (el primer orden de correr una curva cerrada a lo largo de su normal). Con los vértices de una
 * franja fina, en orden de adelante hacia atrás; θ va de 0 a π y retrocede donde la piel es cóncava (el surco de la
 * columna), que achica en vez de agrandar. x2: la otra mitad del cuerpo.
 */
function ringGrowth(inp: Inputs, trunk: Fn, y0: number): Float64Array {
  const { nvBody, X, Y, Z, WA, N0, torsoCz } = inp;
  const pts: [number, number][] = [];
  for (let v = 0; v < nvBody; v++) {
    if (WA[v] === 0 && Math.abs(Y[v]! - y0) < 0.006) pts.push([Math.atan2(X[v]!, Z[v]! - torsoCz(y0)), v]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const out = new Float64Array(8);
  const o = new Float64Array(8);
  const prev = new Float64Array(8);
  let th0 = 0;
  for (let i = 0; i <= pts.length; i++) {
    let th = Math.PI;
    if (i < pts.length) {
      const v = pts[i]![1];
      th = Math.atan2(N0[3 * v]!, N0[3 * v + 2]!);
      trunk(X[v]!, Y[v]!, Z[v]!, o);
      if (i === 0) prev.set(o);
    }
    // Trapecio en θ; en las puntas (adelante y atrás, sobre el plano de simetría) θ vale 0 y π.
    if (th < -0.5 * Math.PI) th += 2 * Math.PI;
    for (let k = 0; k < 8; k++) out[k] = out[k]! + (th - th0) * (prev[k]! + o[k]!);
    prev.set(o);
    th0 = th;
  }
  return out;
}

/** Cuánto lóbulo de atrás deja a cada patrón de pecho y abdomen sin cambiar el perímetro de su cinta (es lineal). */
function ringFix(inp: Inputs): Float64Array {
  const H = inp.sp.H;
  const plain = shapePatterns(inp).trunk;
  const unit = shapePatterns(inp, [1, 1, 1, 1]).trunk;
  const fix = new Float64Array(4);
  for (const [y0, i0] of [
    [LEVELS.chest * H, 0],
    [LEVELS.waist * H, 2],
  ] as const) {
    const a = ringGrowth(inp, plain, y0);
    const b = ringGrowth(inp, unit, y0);
    for (let i = i0; i < i0 + 2; i++) fix[i] = b[i] !== a[i] ? -a[i]! / (b[i]! - a[i]!) : 0;
  }
  return fix;
}

// Generador: cada `yield` es un punto donde el armado en tandas puede soltar el hilo.
export function* buildShapeFields(inp: Inputs): Generator<void, ShapeData> {
  const { sp, nv, nvBody, X, Y, Z, WA, GW, N0, hw, yMin, yMax } = inp;
  const H = sp.H;
  const HWN = hw.length;
  const fix = ringFix(inp);
  const { trunk, arm } = shapePatterns(inp, fix);
  const zi = new Uint8Array(nv * 2).fill(NO_ZONE);
  const hm = new Float32Array(nv * 2);
  const hf = new Float32Array(nv * 2);
  const nm = new Float32Array(nv * 6);
  const nf = new Float32Array(nv * 6);
  const rz = new Float32Array(nv * 3);
  const rzd = new Float32Array(nv * 3);
  const side = new Float32Array(HWN * 8);
  let overflow = 0;
  const S = [0, 1, 2, 3].map(() => new Float64Array(8));
  const tv = new Float64Array(8);
  const tg = new Float64Array(24);
  const av = new Float64Array(8);
  const ag = new Float64Array(24);
  const val = new Float64Array(8);
  const grad = new Float64Array(24);
  // Cabeza, manos y pies (los vértices después del cuerpo) no llevan forma: quedan en cero.
  for (let v = 0; v < nvBody; v++) {
    if ((v & 511) === 511) yield;
    const y = Y[v]!;
    if (y < 0.09) continue;
    const ax = X[v]!;
    const z = Z[v]!;
    const wa = WA[v]!;
    const wc = 1 - wa;
    const f = y / H;
    const onPlane = ax < 1e-6;
    // Relieve: el de arriba del pliegue del pecho es del pecho, el de debajo de la ingle es de las piernas.
    if (wa < 1) {
      const up = smoothstep(0.668, 0.69, f);
      const top = smoothstep(0.8, 0.845, f);
      const low = 1 - smoothstep(0.462, 0.5, f);
      rz[3 * v] = up * (1 - top);
      rz[3 * v + 1] = (1 - up) * (1 - low);
      rz[3 * v + 2] = low;
      // Y cómo cambian con la altura (por metro): con zonas vecinas en niveles opuestos, el relieve cambia de fuerza en
      // 2 cm y eso también inclina la normal.
      const dUp = dSmooth(0.668, 0.69, f) / H;
      const dLow = -dSmooth(0.462, 0.5, f) / H;
      rzd[3 * v] = dUp * (1 - top) - (up * dSmooth(0.8, 0.845, f)) / H;
      rzd[3 * v + 1] = -dUp * (1 - low) - (1 - up) * dLow;
      rzd[3 * v + 2] = dLow;
      sample(trunk, ax, y, z, onPlane, S, tv, tg);
    } else {
      tv.fill(0);
      tg.fill(0);
    }
    if (wa > 0) sample(arm, ax, y, z, onPlane, S, av, ag);
    else {
      av.fill(0);
      ag.fill(0);
    }
    // Mezcla tronco-brazo con el peso "brazo" (y su gradiente, donde el peso cambia).
    const g0 = GW[3 * v]!;
    const g1 = GW[3 * v + 1]!;
    const g2 = GW[3 * v + 2]!;
    for (let i = 0; i < 8; i++) {
      const d = av[i]! - tv[i]!;
      val[i] = wc * tv[i]! + wa * av[i]!;
      grad[3 * i] = wc * tg[3 * i]! + wa * ag[3 * i]! + d * g0;
      grad[3 * i + 1] = wc * tg[3 * i + 1]! + wa * ag[3 * i + 1]! + d * g1;
      grad[3 * i + 2] = wc * tg[3 * i + 2]! + wa * ag[3 * i + 2]! + d * g2;
    }
    const n0 = N0[3 * v]!;
    const n1 = N0[3 * v + 1]!;
    const n2 = N0[3 * v + 2]!;
    let slot = 0;
    for (let zone = 0; zone < SHAPE_ZONES; zone++) {
      const m = val[2 * zone]!;
      const fat = val[2 * zone + 1]!;
      if (Math.abs(m) < 1e-7 && Math.abs(fat) < 1e-7) continue;
      if (slot === 2) {
        overflow++;
        break;
      }
      const s = 2 * v + slot;
      zi[s] = zone;
      hm[s] = m;
      hf[s] = fat;
      // Normal de la superficie corrida: n - (gradiente sobre la superficie) por nivel.
      for (const [k, out] of [
        [2 * zone, nm],
        [2 * zone + 1, nf],
      ] as const) {
        const gx = grad[3 * k]!;
        const gy = grad[3 * k + 1]!;
        const gz = grad[3 * k + 2]!;
        const dn = gx * n0 + gy * n1 + gz * n2;
        out[3 * s] = -(gx - dn * n0);
        out[3 * s + 1] = -(gy - dn * n1);
        out[3 * s + 2] = -(gz - dn * n2);
      }
      slot++;
    }
    // Costado del tronco (lo que mira el brazo para no atravesarlo): cuánto se corre hacia afuera por nivel.
    if (wa < 0.3) {
      const bin = Math.min(HWN - 1, Math.max(0, Math.round(((y - yMin) / (yMax - yMin)) * (HWN - 1))));
      if (ax > hw[bin]! - 0.015) {
        for (let i = 0; i < 8; i++) {
          const o = bin * 8 + i;
          const dx = val[i]! * n0;
          if (Math.abs(dx) > Math.abs(side[o]!)) side[o] = dx;
        }
      }
    }
  }
  return { zi, hm, hf, nm, nf, rz, rzd, side, overflow, fix };
}
