// Proporciones del maniquí: la cabeza es rígida, el cuello es un tubo que no toca la cabeza ni los hombros, y la altura
// estira cada tramo con su exponente de ANSUR II (pierna, cuello, cabeza, brazo, mano, pie). Antes un solo factor
// estiraba todo lo que estaba debajo del cuello, la cabeza escalaba con √altura y el cuello la deformaba.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY_DEFAULTS, BODY_LIMITS, type BodyMeasures, type BodySex } from '../schemas/body';
import { ANSUR } from './anthro';
import {
  createMannequin,
  getMannequinTemplate,
  mannequinAsset,
  setMannequinModel,
  type MannequinTemplate,
} from './mannequin';
import { loopLength, pickLoop, sliceLoops } from './mannequin-mesh';
import { plausibleBody } from './plausibility';

const SEXES = ['male', 'female'] as const;
for (const sex of SEXES) {
  const b = readFileSync(mannequinAsset(sex, 'model'));
  setMannequinModel(sex, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

const OWNER: BodyMeasures = { height: 180, weight: 65.7, neck: 41, chest: 100, arm: 33, waist: 88, back: 118 };
// Cuerpos de todo tipo: los del banco de pruebas, típicos, los del dueño (con lo que guardó con los rangos de antes) y
// combinaciones que no cierran (se dibujan proyectadas).
const BODIES: [BodySex, BodyMeasures][] = [
  ['male', BODY_DEFAULTS.male],
  ['female', BODY_DEFAULTS.female],
  ['male', { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 }],
  ['male', { height: 182, weight: 88, neck: 41, chest: 114, arm: 42, waist: 80, back: 134 }],
  ['male', { height: 195, weight: 72, neck: 36, chest: 92, arm: 28, waist: 76, back: 110 }],
  ['male', { height: 160, weight: 95, neck: 42, chest: 112, arm: 35, waist: 112, back: 120 }],
  ['female', { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 }],
  ['female', { height: 180, weight: 58, neck: 30, chest: 84, arm: 24, waist: 64, back: 96 }],
  ['female', { height: 150, weight: 85, neck: 37, chest: 110, arm: 35, waist: 102, back: 108 }],
  ['male', OWNER],
  ['male', { ...OWNER, height: 230 }],
  ['male', { ...OWNER, height: 120 }],
  ['male', { ...OWNER, weight: 300 }],
  ['male', { ...OWNER, neck: 70 }],
  ['male', { ...OWNER, back: 75.5 }],
  ['male', { ...OWNER, back: 200 }],
  ['male', { height: 160, weight: 55, neck: 60, chest: 85, arm: 25, waist: 70, back: 100 }],
  ['female', { height: 150, weight: 45, neck: 55, chest: 78, arm: 22, waist: 60, back: 88 }],
];

/** Lo que se calcula una vez por sexo sobre la plantilla: posiciones, regiones, triángulos vecinos y puntos de referencia. */
type Tpl = {
  T: MannequinTemplate;
  P0: Float32Array;
  head: number[];
  /** Pares de triángulos vecinos del cuello y la cabeza (para los pliegues). */
  pairs: [number, number][];
  lm: Record<'acromion' | 'deltoid' | 'crotch' | 'chin' | 'jugular' | 'crown' | 'fingertip' | 'heel' | 'toe', number>;
  wrist: number[];
};
const tpls: Partial<Record<BodySex, Tpl>> = {};
function tpl(sex: BodySex): Tpl {
  const cached = tpls[sex];
  if (cached) return cached;
  const T = getMannequinTemplate(sex);
  const nu = T.uniqueCount;
  const { X, Y, Z, SGN, WA, AT, J, region, regionOf } = T;
  const P0 = new Float32Array(nu * 3);
  for (let v = 0; v < nu; v++) P0.set([SGN[v]! * X[v]!, Y[v]!, Z[v]!], 3 * v);
  const all = Array.from({ length: nu }, (_, v) => v);
  const head = all.filter((v) => region[v] === regionOf.head);
  const neck = all.filter((v) => region[v] === regionOf.neck);
  const best = (list: number[], score: (v: number) => number) =>
    list.reduce((a, v) => (score(v) > score(a) ? v : a), list[0]!);
  const hand = all.filter((v) => region[v] === regionOf.hand_l);
  const foot = all.filter((v) => region[v] === regionOf.foot_l);
  const lm = {
    acromion: best(
      all.filter((v) => SGN[v]! > 0 && Math.abs(X[v]! - J[0]) < 0.012 && Math.abs(Z[v]! - J[2]) < 0.025),
      (v) => Y[v]!,
    ),
    deltoid: best(
      all.filter((v) => SGN[v]! > 0 && Math.abs(Y[v]! - T.yDelt) < 0.008),
      (v) => X[v]!,
    ),
    crotch: best(
      all.filter((v) => region[v] === regionOf.pelvis && X[v]! < 0.02),
      (v) => -Y[v]!,
    ),
    chin: best(
      head.filter((v) => X[v]! < 0.012 && Z[v]! > 0),
      (v) => -Y[v]!,
    ),
    jugular: best(
      neck.filter((v) => X[v]! < 0.01 && Z[v]! > T.ZC[v]!),
      (v) => -Y[v]!,
    ),
    crown: best(all, (v) => Y[v]!),
    fingertip: best(hand, (v) => -Y[v]!),
    heel: best(foot, (v) => -Z[v]!),
    toe: best(foot, (v) => Z[v]!),
  };
  const wrist = all.filter((v) => SGN[v]! > 0 && WA[v]! > 0.9 && Math.abs(AT[v]! - T.tWrist) < 0.006);
  // Triángulos vecinos (por arista) que tocan el cuello o la cabeza.
  const inNH = (v: number) => region[v] === regionOf.head || region[v] === regionOf.neck;
  const edges = new Map<number, number>();
  const pairs: [number, number][] = [];
  for (let t = 0; t < T.tri.length / 3; t++) {
    const vs = [T.tri[3 * t]!, T.tri[3 * t + 1]!, T.tri[3 * t + 2]!];
    if (!vs.some(inNH)) continue;
    for (let e = 0; e < 3; e++) {
      const a = Math.min(vs[e]!, vs[(e + 1) % 3]!);
      const b = Math.max(vs[e]!, vs[(e + 1) % 3]!);
      const key = a * nu + b;
      const other = edges.get(key);
      if (other === undefined) edges.set(key, t);
      else pairs.push([other, t]);
    }
  }
  return (tpls[sex] = { T, P0, head, pairs, lm, wrist });
}

const pt = (P: Float32Array, v: number) => [P[3 * v]!, P[3 * v + 1]!, P[3 * v + 2]!] as const;
const centroid = (P: Float32Array, list: number[]) =>
  [0, 1, 2].map((k) => list.reduce((s, v) => s + P[3 * v + k]!, 0) / list.length) as [number, number, number];
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

function normal(P: Float32Array, tri: Uint32Array, t: number): [number, number, number] {
  const [i, j, k] = [3 * tri[3 * t]!, 3 * tri[3 * t + 1]!, 3 * tri[3 * t + 2]!];
  const u = [P[j]! - P[i]!, P[j + 1]! - P[i + 1]!, P[j + 2]! - P[i + 2]!];
  const w = [P[k]! - P[i]!, P[k + 1]! - P[i + 1]!, P[k + 2]! - P[i + 2]!];
  const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
  const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
  return [n[0]! / l, n[1]! / l, n[2]! / l];
}
const angle = (a: readonly number[], b: readonly number[]) =>
  (Math.acos(Math.max(-1, Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!))) * 180) / Math.PI;
/** Aristas del cuello y la cabeza que se cerraron más de `deg` grados respecto de la plantilla (un pliegue nuevo). */
function neckCreases(t: Tpl, P: Float32Array, deg = 40): number {
  let n = 0;
  for (const [a, b] of t.pairs) {
    const d =
      angle(normal(P, t.T.tri, a), normal(P, t.T.tri, b)) - angle(normal(t.P0, t.T.tri, a), normal(t.P0, t.T.tri, b));
    if (d > deg) n++;
  }
  return n;
}

const area = (P: Float32Array, tri: Uint32Array, t: number) => {
  const [i, j, k] = [3 * tri[3 * t]!, 3 * tri[3 * t + 1]!, 3 * tri[3 * t + 2]!];
  const u = [P[j]! - P[i]!, P[j + 1]! - P[i + 1]!, P[j + 2]! - P[i + 2]!];
  const w = [P[k]! - P[i]!, P[k + 1]! - P[i + 1]!, P[k + 2]! - P[i + 2]!];
  return Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!);
};
/** El salto más grande de estiramiento (ln del área contra la plantilla) entre triángulos vecinos del cuello y la cabeza. */
function areaJump(t: Tpl, P: Float32Array): number {
  const g = (k: number) => Math.log(area(P, t.T.tri, k) / area(t.P0, t.T.tri, k));
  let worst = 0;
  for (const [a, b] of t.pairs) worst = Math.max(worst, Math.abs(g(a) - g(b)));
  return worst;
}

/** La cabeza contra la plantilla, sin traslación y con una escala uniforme: la escala y el residuo (% del tamaño). */
function headFit(t: Tpl, P: Float32Array): { scale: number; residualPct: number } {
  const ca = centroid(t.P0, t.head);
  const cb = centroid(P, t.head);
  let sa = 0;
  let sb = 0;
  for (const v of t.head) {
    for (let k = 0; k < 3; k++) {
      sa += (t.P0[3 * v + k]! - ca[k]!) ** 2;
      sb += (P[3 * v + k]! - cb[k]!) ** 2;
    }
  }
  const scale = Math.sqrt(sb / sa);
  let r2 = 0;
  for (const v of t.head) {
    for (let k = 0; k < 3; k++) r2 += (P[3 * v + k]! - cb[k]! - scale * (t.P0[3 * v + k]! - ca[k]!)) ** 2;
  }
  // Residuo sobre el radio de giro de la cabeza ya escalada.
  return { scale, residualPct: (100 * Math.sqrt(r2 / sa)) / scale };
}

// Lo que dice ANSUR para un largo con exponente b, relativo a la escala pareja: (estatura acotada / la por defecto)^(b − 1).
const relAnsur = (sex: BodySex, height: number, b: number) => {
  const [lo, hi] = ANSUR.guards.statureEvalCm;
  return (Math.min(hi, Math.max(lo, height)) / BODY_DEFAULTS[sex].height) ** (b - 1);
};

describe('cabeza rígida', () => {
  // La cabeza escala pareja con la altura: ANSUR da 0,36–0,39 para su alto y 0,25–0,28 para su contorno; con ~0,3 para
  // las dos erra < 3 %.
  it.each(BODIES)('%s %j: la cabeza solo cambia de tamaño, y con la altura', (sex, measures) => {
    const t = tpl(sex);
    const body = createMannequin(sex, measures);
    const { scale, residualPct } = headFit(t, body.positions);
    const H = plausibleBody(sex, measures).draw.height;
    expect(residualPct).toBeLessThan(0.3);
    const expected = (H / 100 / t.T.H) * relAnsur(sex, H, 0.3);
    expect(Math.abs(scale / expected - 1), `escala ${scale.toFixed(4)}, ANSUR ${expected.toFixed(4)}`).toBeLessThan(
      0.01,
    );
  });

  it.each(SEXES)('%s: con la altura fija, las otras seis medidas no mueven ningún punto de la cabeza', (sex) => {
    const t = tpl(sex);
    const body = createMannequin(sex);
    const ref = Float32Array.from(t.head.flatMap((v) => pt(body.positions, v)));
    let worst = 0;
    let where = '';
    for (const key of ['weight', 'neck', 'chest', 'arm', 'waist', 'back'] as const) {
      const { min, max } = BODY_LIMITS[key];
      for (let i = 0; i <= 4; i++) {
        const value = min + ((max - min) * i) / 4;
        body.deform({ ...BODY_DEFAULTS[sex], [key]: value });
        t.head.forEach((v, j) => {
          const d = dist(pt(body.positions, v), [ref[3 * j]!, ref[3 * j + 1]!, ref[3 * j + 2]!]);
          if (d > worst) [worst, where] = [d, `${key} ${value}`];
        });
      }
    }
    expect(1000 * worst, where).toBeLessThan(0.2); // mm
  });
});

describe('cuello: un tubo que no toca la cabeza ni los hombros', () => {
  // Antes el mentón era 40 % cuello: con 45 cm la cara salía como un hocico, y el trapecio, 90 % cuello, corría el
  // acromion de 14,2 a 21,4 cm. Se barre todo lo que la figura dibuja con el pecho por defecto (plausibleBody lo acota).
  it.each(SEXES)('%s: de punta a punta de su banda', (sex) => {
    const t = tpl(sex);
    const { T } = t;
    const base = BODY_DEFAULTS[sex];
    const band = [BODY_LIMITS.neck.min, BODY_LIMITS.neck.max].map(
      (neck) => plausibleBody(sex, { ...base, neck }).draw.neck,
    );
    const body = createMannequin(sex);
    const P = body.positions;
    const ref = P.slice();
    // El tronco de la cinta del pecho para arriba, fuera del tubo (espalda alta, hombros): el calibrador los corre
    // < 0,5 mm (lo que no se mide sale solo de la altura y el peso, así que el cuello ya no mueve ni piernas ni cadera).
    const outside: number[] = [];
    for (let v = 0; v < T.uniqueCount; v++) {
      if (T.WN[v] === 0 && T.WH[v] === 0 && T.WA[v] === 0 && T.Y[v]! > T.levels.chest) outside.push(v);
    }
    const acromion: number[] = [];
    const deltoid: number[] = [];
    const broken: string[] = [];
    // Sin transiciones bruscas: el estiramiento salta entre vecinos a lo sumo 0,21 con el cuello más grueso y 0,30 con
    // el más fino (la cabeza no adelgaza con el cuello y el salto debajo del mentón crece con esa diferencia). Eran el
    // doble y el triple del salto de la figura por defecto (0,108 / 0,101) hasta que la bajada de la cabeza se alargó y
    // se alisó: ahora la figura por defecto da 0,06 y el umbral queda fijo en lo que ya se aceptaba.
    const jump0 = areaJump(t, P);
    expect(jump0).toBeLessThan(0.08);
    for (let i = 0; i <= 8; i++) {
      const neck = band[0]! + ((band[1]! - band[0]!) * i) / 8;
      body.deform({ ...base, neck });
      const error = Math.abs(body.measure().neck / neck - 1);
      if (!(error < 0.005))
        broken.push(`cuello ${neck.toFixed(1)}: mide ${(100 * error).toFixed(2)} % de más o de menos`);
      const creases = neckCreases(t, P);
      if (creases) broken.push(`cuello ${neck.toFixed(1)}: ${creases} pliegues de más de 40°`);
      const jump = areaJump(t, P);
      if (jump > (neck >= base.neck ? 0.21 : 0.3)) {
        broken.push(`cuello ${neck.toFixed(1)}: salto de área ${jump.toFixed(3)} (base ${jump0.toFixed(3)})`);
      }
      let head = 0;
      for (const v of t.head) head = Math.max(head, dist(pt(P, v), pt(ref, v)));
      if (head > 1e-6) broken.push(`cuello ${neck.toFixed(1)}: la cabeza se movió ${(1000 * head).toFixed(2)} mm`);
      let rest = 0;
      for (const v of outside) rest = Math.max(rest, dist(pt(P, v), pt(ref, v)));
      if (rest > 5e-4) broken.push(`cuello ${neck.toFixed(1)}: los hombros se movieron ${(1000 * rest).toFixed(2)} mm`);
      acromion.push(P[3 * t.lm.acromion]!);
      deltoid.push(P[3 * t.lm.deltoid]!);
    }
    expect(broken).toEqual([]);
    expect(Math.max(...acromion) - Math.min(...acromion)).toBeLessThan(0.003);
    expect(Math.max(...deltoid) - Math.min(...deltoid)).toBeLessThan(0.002);
    expect(band[1]! - band[0]!).toBeGreaterThan(8); // el barrido es de verdad: 8,6 cm en la mujer, 10 en el hombre
  });
});

describe('altura por tramos (ANSUR II)', () => {
  // Cada tramo crece con su exponente (fracción de la estatura × (H/Href)^(b − 1)); fuera de 145–205 cm se escala parejo.
  // Antes: entrepierna, mano y pie en la misma fracción a cualquier altura, y la cabeza con √altura (de 1,10 a 0,887 de
  // ancho sobre alto con 120 y 230 cm).
  it.each(SEXES)('%s: de 135 a 215 cm', (sex) => {
    const t = tpl(sex);
    const { T, lm } = t;
    const L = ANSUR[sex].lengthByStature;
    const base = BODY_DEFAULTS[sex];
    const body = createMannequin(sex);
    const P = body.positions;
    // Las fracciones de la figura por defecto (las de la plantilla) y sus anchos de cabeza, muñeca y antebrazo.
    const box = () => {
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const v of t.head) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, P[3 * v + k]!);
          hi[k] = Math.max(hi[k]!, P[3 * v + k]!);
        }
      }
      return hi.map((h, k) => h - lo[k]!);
    };
    const armRing = (tc: number) => {
      const c = centroid(
        t.P0,
        Array.from({ length: T.uniqueCount }, (_, v) => v).filter(
          (v) => T.SGN[v]! > 0 && T.WA[v]! > 0.9 && Math.abs(T.AT[v]! - tc) < 0.004,
        ),
      );
      return pickLoop(t.P0, sliceLoops(t.P0, T.tri, null, c[0], c[1], c[2], T.sT, -T.cT, 0), c[0], c[1], c[2])!;
    };
    const wristRing = armRing(T.tWrist - 0.012);
    const forearmRing = armRing(T.tElbow + 0.27 * (T.tWrist - T.tElbow));
    const read = (H: number) => {
      const h = H / 100;
      const y = (v: number) => P[3 * v + 1]!;
      const [w, hh, d] = box();
      return {
        crotch: y(lm.crotch) / h,
        head: (y(lm.crown) - y(lm.chin)) / h,
        vertexToJugular: (y(lm.crown) - y(lm.jugular)) / h,
        arm: dist(pt(P, lm.acromion), centroid(P, t.wrist)) / h,
        hand: dist(centroid(P, t.wrist), pt(P, lm.fingertip)) / h,
        foot: (P[3 * lm.toe + 2]! - P[3 * lm.heel + 2]!) / h,
        headWidth: w! / hh!,
        headDepth: d! / hh!,
        wristOverForearm: loopLength(P, wristRing) / loopLength(P, forearmRing),
      };
    };
    const ref = read(base.height);
    const broken: string[] = [];
    const check = (label: string, got: number, want: number, tol: number, relative = false) => {
      const off = relative ? Math.abs(got / want - 1) : Math.abs(got - want);
      if (!(off <= tol)) broken.push(`${label}: ${got.toFixed(4)}, se esperaba ${want.toFixed(4)}`);
    };
    for (let H = 135; H <= 215; H += 5) {
      const bounds = body.deform({ ...base, height: H });
      const r = read(H);
      check(`${H} altura`, 100 * (bounds.yMax - bounds.yMin), H, 0.002, true);
      check(`${H} entrepierna`, r.crotch, ref.crotch * relAnsur(sex, H, L.leg.b.stature), 0.004);
      // El alto de la cabeza con la escala pareja (~0,3) contra el que da ANSUR (0,36 / 0,39): < 3 %.
      check(`${H} cabeza`, r.head, ref.head * relAnsur(sex, H, L.headHeight.b.stature), 0.03, true);
      // El cuello de adelante (del mentón a la horquilla) completa la coronilla→horquilla de ANSUR (0,68 / 0,69), salvo
      // donde su escala llega al tope de ANSUR (0,75 a 1,3 de la del cuerpo por defecto).
      const neckScale = ((r.vertexToJugular - r.head) / (ref.vertexToJugular - ref.head)) * relAnsur(sex, H, 2);
      const [n0, n1] = ANSUR.guards.neckScale;
      check(`${H} escala del cuello`, Math.min(n1, Math.max(n0, neckScale)), neckScale, 0.01);
      if (neckScale > n0 + 0.01 && neckScale < n1 - 0.01) {
        check(
          `${H} cabeza y cuello`,
          r.vertexToJugular,
          ref.vertexToJugular * relAnsur(sex, H, L.vertexSuprasternale.b.stature),
          0.002,
        );
      }
      check(`${H} brazo`, r.arm, ref.arm * relAnsur(sex, H, L.armToWrist.b.stature), 0.03, true);
      check(`${H} mano`, r.hand, ref.hand * relAnsur(sex, H, L.hand.b.stature), 0.03, true);
      check(`${H} pie`, r.foot, ref.foot * relAnsur(sex, H, L.foot.b.stature), 0.03, true);
      check(`${H} ancho/alto de la cabeza`, r.headWidth, ref.headWidth, 0.005, true);
      check(`${H} fondo/alto de la cabeza`, r.headDepth, ref.headDepth, 0.005, true);
      check(`${H} muñeca/antebrazo`, r.wristOverForearm, ref.wristOverForearm, 0.05);
    }
    expect(broken).toEqual([]);
  });

  it.each(SEXES)('%s: la cabeza no se agranda de golpe: el tamaño crece de a poco con la altura', (sex) => {
    const t = tpl(sex);
    const body = createMannequin(sex);
    let prev = 0;
    for (let H = BODY_LIMITS.height.min; H <= BODY_LIMITS.height.max; H += 1) {
      body.deform({ ...BODY_DEFAULTS[sex], height: H });
      const { scale } = headFit(t, body.positions);
      expect(scale).toBeGreaterThan(prev);
      if (prev) expect(scale / prev - 1).toBeLessThan(0.008); // ~0,6 %/cm afuera de 145–205 (escala pareja)
      prev = scale;
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Espalda, brazo contra el tronco y panza
// ---------------------------------------------------------------------------------------------

/** Lo que mira la espalda en una plantilla: el costado del cuello, el acromion, el deltoides y la línea de los hombros. */
type Girdle = { neckSide: number; acromion: number; deltoid: number; top: number[]; armL: number[]; bodyT: number[] };
const girdles: Partial<Record<BodySex, Girdle>> = {};
function girdle(sex: BodySex): Girdle {
  const cached = girdles[sex];
  if (cached) return cached;
  const { T, lm } = tpl(sex);
  const { X, Y, Z, SGN, ZC, region, regionOf, levels } = T;
  const all = Array.from({ length: T.uniqueCount }, (_, v) => v);
  const arms = new Set<number>(
    ['upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'].map(
      (n) => regionOf[n as keyof typeof regionOf],
    ),
  );
  const isArm = (v: number) => arms.has(region[v]!);
  const sideScore = (u: number) => X[u]! - 2 * Math.abs(Z[u]! - ZC[u]!) - 3 * Math.max(0, Y[u]! - (levels.neck - 0.03));
  const neckSide = all
    .filter((v) => region[v] === regionOf.neck && SGN[v]! > 0 && Y[v]! < levels.neck)
    .reduce((a, v) => (sideScore(v) > sideScore(a) ? v : a));
  const topRegions = new Set<number>([regionOf.neck, regionOf.chest, regionOf.upper_arm_l]);
  const top = all.filter((v) => SGN[v]! > 0 && topRegions.has(region[v]!));
  const armL = all.filter((v) => SGN[v]! > 0 && isArm(v));
  const bodyT: number[] = [];
  for (let t = 0; t < T.tri.length / 3; t++) {
    if (!isArm(T.tri[3 * t]!) && !isArm(T.tri[3 * t + 1]!) && !isArm(T.tri[3 * t + 2]!)) bodyT.push(t);
  }
  return (girdles[sex] = { neckSide, acromion: lm.acromion, deltoid: lm.deltoid, top, armL, bodyT });
}

/**
 * La línea de arriba de los hombros, de frente (cada 1 cm, del costado del cuello a 3 cm antes del borde del deltoides):
 * la caída más grande en 1 cm (escalón de "capa"), los cm casi planos ("repisa") y la pendiente del trapecio.
 */
function shoulderLine(g: Girdle, P: Float32Array) {
  const xs = P[3 * g.neckSide]!;
  const xd = P[3 * g.deltoid]!;
  const zJ = P[3 * g.acromion + 2]!;
  const nb = Math.ceil((xd + 0.02) / 0.01) + 1;
  const top = new Float64Array(nb).fill(-Infinity);
  for (const v of g.top) {
    const x = P[3 * v]!;
    if (x <= 0 || Math.abs(P[3 * v + 2]! - zJ) > 0.06) continue;
    const b = Math.round(x / 0.01);
    if (b < nb) top[b] = Math.max(top[b]!, P[3 * v + 1]!);
  }
  const b0 = Math.round((xs + 0.01) / 0.01);
  const b1 = Math.round((xd - 0.03) / 0.01);
  let cliff = 0;
  let flat = 0;
  for (let b = b0 + 1; b <= b1; b++) {
    if (!Number.isFinite(top[b]!) || !Number.isFinite(top[b - 1]!)) continue;
    const drop = top[b - 1]! - top[b]!;
    cliff = Math.max(cliff, drop);
    if (drop < 0.0018) flat++; // menos de ~10° en ese centímetro
  }
  return { cliff, flat, trapDeg: (Math.atan2(top[b0]! - top[b1]!, (b1 - b0) * 0.01) * 180) / Math.PI };
}

/** Vértices del brazo izquierdo adentro del cuerpo sin brazos (cortes cada 1 cm debajo de la axila, paridad en XZ). */
function armInside(sex: BodySex, P: Float32Array): { verts: number; depth: number; hand: number } {
  const { T } = tpl(sex);
  const g = girdle(sex);
  const tri = T.tri;
  let yTop = Infinity;
  for (const v of g.armL) if (T.WA[v]! < 1) yTop = Math.min(yTop, P[3 * v + 1]!);
  yTop -= 0.03;
  const bins = new Map<number, number[]>();
  for (const v of g.armL) {
    const y = P[3 * v + 1]!;
    if (y > yTop || y < 0.05) continue;
    const b = Math.round(y / 0.01);
    bins.set(b, [...(bins.get(b) ?? []), v]);
  }
  const hand = new Set<number>([T.regionOf.hand_l, T.regionOf.hand_r]);
  let verts = 0;
  let depth = 0;
  let inHand = 0;
  for (const [b, list] of bins) {
    const y0 = b * 0.01;
    const seg: [number, number, number, number][] = [];
    for (const t of g.bodyT) {
      const pts: number[] = [];
      for (const [p, q] of [
        [tri[3 * t]!, tri[3 * t + 1]!],
        [tri[3 * t + 1]!, tri[3 * t + 2]!],
        [tri[3 * t + 2]!, tri[3 * t]!],
      ] as const) {
        const dp = P[3 * p + 1]! - y0;
        const dq = P[3 * q + 1]! - y0;
        if (dp >= 0 === dq >= 0) continue;
        const u = dp / (dp - dq);
        pts.push(P[3 * p]! + (P[3 * q]! - P[3 * p]!) * u, P[3 * p + 2]! + (P[3 * q + 2]! - P[3 * p + 2]!) * u);
      }
      if (pts.length === 4) seg.push(pts as [number, number, number, number]);
    }
    for (const v of list) {
      const x = P[3 * v]!;
      const z = P[3 * v + 2]!;
      let cross = 0;
      let dmin = Infinity;
      for (const [x1, z1, x2, z2] of seg) {
        if (z1 > z !== z2 > z && x1 + ((z - z1) * (x2 - x1)) / (z2 - z1) > x) cross++;
        const dx = x2 - x1;
        const dz = z2 - z1;
        const u = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1e-12)));
        dmin = Math.min(dmin, Math.hypot(x - x1 - u * dx, z - z1 - u * dz));
      }
      if (cross % 2 === 1) {
        verts++;
        depth = Math.max(depth, dmin);
        if (hand.has(T.region[v]!)) inHand++;
      }
    }
  }
  return { verts, depth, hand: inHand };
}

/** Triángulos cuya normal se dio vuelta contra la plantilla. */
function flips(sex: BodySex, P: Float32Array): number {
  const { T, P0 } = tpl(sex);
  let n = 0;
  for (let t = 0; t < T.tri.length / 3; t++) {
    const a = normal(P0, T.tri, t);
    const b = normal(P, T.tri, t);
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0) n++;
  }
  return n;
}

describe('espalda: sin capa ni repisa en todo lo que la figura dibuja', () => {
  // Antes la espalda escalaba todo el corte de los hombros desde el medio del cuerpo y el pecho la usaba de "marco":
  // con poca espalda los hombros quedaban en capa (escalón de 4,9 cm, 72 triángulos dados vuelta) y el pecho en punta;
  // con mucha, una repisa de 8 cm. Ahora el hueso tiene el ancho que da ANSUR (la espalda lo mueve a la 0,97 / 1,01), la
  // clavícula se alarga desde la base del cuello y lo blando (deltoides y fondo de atrás) cierra la medida.
  it.each(SEXES)(
    '%s: de la espalda más chica a la más grande que dibuja',
    (sex) => {
      const base = BODY_DEFAULTS[sex];
      const t = tpl(sex);
      const g = girdle(sex);
      const [lo, hi] = [BODY_LIMITS.back.min, BODY_LIMITS.back.max].map(
        (back) => plausibleBody(sex, { ...base, back }).draw.back,
      ) as [number, number];
      const body = createMannequin(sex);
      const P = body.positions;
      const ring = t.T.rings.chest;
      const chestWD = () => {
        let w = 0;
        let z0 = Infinity;
        let z1 = -Infinity;
        for (let i = 0; i < ring.a.length; i++) {
          const [a, b, u] = [ring.a[i]!, ring.b[i]!, ring.t[i]!];
          w = Math.max(w, Math.abs(P[3 * a]! + (P[3 * b]! - P[3 * a]!) * u));
          const z = P[3 * a + 2]! + (P[3 * b + 2]! - P[3 * a + 2]!) * u;
          z0 = Math.min(z0, z);
          z1 = Math.max(z1, z);
        }
        return [w, z1 - z0] as const;
      };
      const [w0, d0] = chestWD();
      const trap0 = shoulderLine(g, P).trapDeg;
      const head = Float32Array.from(t.head.flatMap((v) => pt(P, v)));
      const broken: string[] = [];
      const delt: [number, number][] = [];
      for (let i = 0; i <= 6; i++) {
        const back = lo + ((hi - lo) * i) / 6;
        body.deform({ ...base, back });
        const tag = `espalda ${back.toFixed(1)}`;
        const error = Math.abs(body.measure().back / back - 1);
        if (!(error < 0.01)) broken.push(`${tag}: mide ${(100 * error).toFixed(2)} % de más o de menos`);
        const { cliff, flat, trapDeg } = shoulderLine(g, P);
        if (cliff > 0.02) broken.push(`${tag}: escalón de ${(100 * cliff).toFixed(2)} cm`);
        if (flat > 3) broken.push(`${tag}: repisa de ${flat} cm`);
        if (Math.abs(trapDeg - trap0) > 15)
          broken.push(`${tag}: trapecio a ${trapDeg.toFixed(1)}° (${trap0.toFixed(1)}°)`);
        // En la punta de abajo (la espalda más chica que ANSUR da por posible) el hombre deja 2 triángulos de canto.
        const f = flips(sex, P);
        if (f > 2) broken.push(`${tag}: ${f} triángulos dados vuelta`);
        const arm = armInside(sex, P);
        if (arm.verts > 30 || arm.depth > 0.007) {
          broken.push(`${tag}: brazo adentro ${arm.verts} / ${(100 * arm.depth).toFixed(2)} cm`);
        }
        const [w, d] = chestWD();
        const tol = back >= base.back ? 0.03 : 0.08;
        if (Math.abs(w / w0 - 1) > tol || Math.abs(d / d0 - 1) > tol) {
          broken.push(`${tag}: el pecho cambia de forma (${(w / w0).toFixed(3)} × ${(d / d0).toFixed(3)})`);
        }
        let moved = 0;
        t.head.forEach((v, j) => {
          moved = Math.max(moved, dist(pt(P, v), [head[3 * j]!, head[3 * j + 1]!, head[3 * j + 2]!]));
        });
        if (moved > 2e-4) broken.push(`${tag}: la cabeza se movió ${(1000 * moved).toFixed(2)} mm`);
        delt.push([Math.log(back), Math.log(P[3 * g.deltoid]!)]);
      }
      expect(broken).toEqual([]);
      // El ancho de los deltoides sigue a la espalda menos que antes (1,6); ANSUR, con todo lo demás fijo, da 0,7.
      const [x0, y0] = delt[0]!;
      const [x1, y1] = delt[delt.length - 1]!;
      expect((y1 - y0) / (x1 - x0)).toBeLessThan(1.2);
      expect(hi - lo).toBeGreaterThan(20); // el barrido es de verdad: 21,8 cm en el hombre, 22,6 en la mujer
    },
    60_000,
  );
});

const ARM_BODIES: [string, BodySex, BodyMeasures][] = [
  ['m_base', 'male', BODY_DEFAULTS.male],
  ['f_base', 'female', BODY_DEFAULTS.female],
  ['m_heavy', 'male', { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 }],
  ['m_athletic', 'male', { height: 182, weight: 88, neck: 41, chest: 114, arm: 42, waist: 80, back: 134 }],
  ['m_slim', 'male', { height: 180, weight: 62, neck: 35, chest: 88, arm: 27, waist: 72, back: 104 }],
  ['f_heavy', 'female', { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 }],
  ['f_athletic', 'female', { height: 170, weight: 63, neck: 32, chest: 92, arm: 29, waist: 66, back: 104 }],
  ['m-alto-flaco', 'male', { height: 195, weight: 72, neck: 36, chest: 92, arm: 28, waist: 76, back: 110 }],
  ['m-bajo-pesado', 'male', { height: 160, weight: 95, neck: 42, chest: 112, arm: 35, waist: 112, back: 120 }],
  ['m-musculoso', 'male', { height: 178, weight: 90, neck: 42, chest: 115, arm: 40, waist: 82, back: 132 }],
  ['m-con-panza', 'male', { height: 172, weight: 92, neck: 41, chest: 108, arm: 33, waist: 110, back: 120 }],
  ['f-alta-flaca', 'female', { height: 180, weight: 58, neck: 30, chest: 84, arm: 24, waist: 64, back: 96 }],
  ['f-baja-pesada', 'female', { height: 150, weight: 85, neck: 37, chest: 110, arm: 35, waist: 102, back: 108 }],
  ['f-musculosa', 'female', { height: 168, weight: 66, neck: 33, chest: 94, arm: 31, waist: 68, back: 106 }],
  ['f-con-panza', 'female', { height: 160, weight: 78, neck: 35, chest: 104, arm: 31, waist: 100, back: 104 }],
  ['ansur-h-p5', 'male', { height: 164.8, weight: 64.4, neck: 36, chest: 92.2, arm: 27.8, waist: 76.8, back: 108 }],
  [
    'ansur-h-p50',
    'male',
    { height: 175.5, weight: 84.6, neck: 39.5, chest: 105.6, arm: 33.2, waist: 93.7, back: 117.6 },
  ],
  [
    'ansur-h-p95',
    'male',
    { height: 187, weight: 110.7, neck: 44.3, chest: 120.7, arm: 39.3, waist: 113.1, back: 128.8 },
  ],
  ['ansur-m-p5', 'female', { height: 152.5, weight: 51.3, neck: 30.2, chest: 82.4, arm: 24.9, waist: 71, back: 94.4 }],
  [
    'ansur-m-p50',
    'female',
    { height: 162.6, weight: 66.8, neck: 32.8, chest: 94, arm: 29.4, waist: 85.2, back: 102.7 },
  ],
  ['ansur-m-p95', 'female', { height: 174, weight: 87.1, neck: 36.3, chest: 109.4, arm: 35, waist: 104, back: 111.9 }],
  ...BODIES.slice(9, 16).map(([sex, m], i): [string, BodySex, BodyMeasures] => [`dueño ${i}`, sex, m]),
];

describe('el brazo no atraviesa el tronco', () => {
  // Antes el brazo se probaba en 5 puntos contra lo más ancho del tronco en cualquier fondo, con 3 cm de permiso en el
  // bíceps: el pecho y la panza que crecen hacia adelante no contaban y en cuerpos típicos quedaba hasta 69 vértices y
  // 1,9 cm adentro. Ahora cada punto (del bíceps a la punta de los dedos) es el corte real del brazo, en su fondo.
  // Y sin triángulos dados vuelta (el pliegue de atrás de la axila se daba vuelta al abrir el brazo).
  it.each(ARM_BODIES)('%s', (_name, sex, measures) => {
    const body = createMannequin(sex, measures);
    const arm = armInside(sex, body.positions);
    expect(arm.verts, `${arm.verts} vértices, ${(100 * arm.depth).toFixed(2)} cm`).toBeLessThanOrEqual(10);
    // El hombre pesado deja 5,7 mm en el bíceps contra el dorsal (la plantilla ya apoya ahí 2 mm).
    expect(arm.depth).toBeLessThan(0.006);
    expect(flips(sex, body.positions)).toBe(0);
  });

  // Con la panza en lo más grande que se dibuja (y la mano a la altura del pubis), la mano no entra en la panza. El
  // tercero es la punta de BODY_LIMITS que dejaba la mano 2,4 cm adentro: 135 cm, pecho 68 y panza 91,8.
  it.each([
    ['male', { height: 175, weight: 175, neck: 50, chest: 135, arm: 44, waist: 175, back: 140 }],
    ['female', { height: 162, weight: 150, neck: 42, chest: 135, arm: 44, waist: 175, back: 122 }],
    ['male', { height: 135, weight: 60.2, neck: 37.9, chest: 68, arm: 18, waist: 91.8, back: 95.2 }],
  ] as [BodySex, BodyMeasures][])('%s %j: la mano no entra en la panza', (sex, measures) => {
    const body = createMannequin(sex, measures);
    expect(armInside(sex, body.positions).hand).toBe(0);
  });
});

describe('panza grande: redonda de perfil, no una carpa', () => {
  // Con 130 cm de panza o más, la curva de nudos armaba una rampa recta del pecho a la punta de la panza. Ahora la panza
  // tiene un perfil propio: lo más saliente en el ombligo, y cae en curva hacia el bajo busto y hacia el pubis.
  it.each([
    ['male', { height: 175, weight: 150, neck: 48, chest: 135, arm: 41, waist: 150, back: 138 }],
    ['male', { height: 175, weight: 175, neck: 50, chest: 135, arm: 44, waist: 175, back: 140 }],
    ['female', { height: 162, weight: 125, neck: 40, chest: 130, arm: 40, waist: 140, back: 118 }],
    ['female', { height: 162, weight: 150, neck: 42, chest: 135, arm: 44, waist: 175, back: 122 }],
  ] as [BodySex, BodyMeasures][])('%s %j', (sex, measures) => {
    const body = createMannequin(sex, measures);
    const { T } = tpl(sex);
    const P = body.positions;
    // El frente sobre la línea del medio (lo más adelante cada 1 cm), del pubis al bajo busto.
    const yOf = (yT: number) => {
      let best = 0;
      for (let v = 0; v < T.uniqueCount; v++) {
        if (T.X[v]! < 0.01 && Math.abs(T.Y[v]! - yT) < Math.abs(T.Y[best]! - yT)) best = v;
      }
      return P[3 * best + 1]!;
    };
    const yU = yOf(T.levels.underbust);
    const yP = yOf(T.levels.crotch + 0.25 * (T.levels.hip - T.levels.crotch));
    const front = new Map<number, number>();
    for (let v = 0; v < T.uniqueCount; v++) {
      if (T.WA[v]! > 0 || T.X[v]! > 0.02 || T.Z[v]! < T.ZC[v]!) continue;
      const y = P[3 * v + 1]!;
      if (y < yP - 0.01 || y > yU + 0.01) continue;
      const b = Math.round(y / 0.01);
      front.set(b, Math.max(front.get(b) ?? -Infinity, P[3 * v + 2]!));
    }
    const keys = [...front.keys()].sort((a, b) => a - b);
    const zAt = (y: number) => {
      const u = y / 0.01;
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1]! < u) i++;
      const [a, b] = [keys[i]!, keys[i + 1]!];
      return front.get(a)! + ((front.get(b)! - front.get(a)!) * (u - a)) / (b - a);
    };
    const [zU, zP] = [zAt(yU), zAt(yP)];
    let apexY = yP;
    let apexZ = -Infinity;
    for (const b of keys) {
      if (front.get(b)! > apexZ) [apexZ, apexY] = [front.get(b)!, b * 0.01];
    }
    // Cuánto se separa el frente de la cuerda bajo busto–pubis, contra lo que la panza sobresale de esas dos puntas.
    let sep = 0;
    let sepUp = 0;
    for (const b of keys) {
      const y = b * 0.01;
      const z = front.get(b)!;
      if (y >= yP && y <= yU) sep = Math.max(sep, z - (zP + ((zU - zP) * (y - yP)) / (yU - yP)));
      if (y >= apexY && y <= yU) sepUp = Math.max(sepUp, z - (zU + ((apexZ - zU) * (yU - y)) / (yU - apexY)));
    }
    expect(sep).toBeGreaterThan(0.35 * (apexZ - Math.max(zU, zP)));
    // Y la subida hacia el bajo busto es una curva, no una recta (antes, 0,06 a 0,14 de lo que sobresale).
    expect(sepUp / (apexZ - zU)).toBeGreaterThan(0.17);
    // Lo más saliente queda entre el pubis y el bajo busto, no en una punta.
    expect((apexY - yP) / (yU - yP)).toBeGreaterThan(0.4);
    expect((apexY - yP) / (yU - yP)).toBeLessThan(0.7);
  });
});

describe('cuello fino o grueso para la cabeza y la altura: sin pliegues ni collar', () => {
  // Con la cabeza rígida, un cuello fino para la cabeza (alto y flaco, 215 cm, el cuello más fino de la banda) dejaba de
  // 58 a 85 pliegues de más de 20° en diagonal debajo de la mandíbula; ahora la bajada de la cabeza es más larga y lisa.
  it.each([
    ['male', { height: 195, weight: 72, neck: 36, chest: 92, arm: 28, waist: 76, back: 110 }],
    ['female', { height: 180, weight: 58, neck: 30, chest: 84, arm: 24, waist: 64, back: 96 }],
    ['male', { ...BODY_DEFAULTS.male, height: 205 }],
    ['male', { ...BODY_DEFAULTS.male, height: 215 }],
    ['female', { ...BODY_DEFAULTS.female, height: 215 }],
    ['male', { ...BODY_DEFAULTS.male, neck: BODY_LIMITS.neck.min }],
    ['female', { ...BODY_DEFAULTS.female, neck: BODY_LIMITS.neck.min }],
  ] as [BodySex, BodyMeasures][])('%s %j: debajo de la mandíbula', (sex, measures) => {
    const body = createMannequin(sex, measures);
    expect(neckCreases(tpl(sex), body.positions, 20)).toBeLessThanOrEqual(4);
    expect(neckCreases(tpl(sex), body.positions)).toBe(0);
  });

  // Captura 2 del dueño (120 cm, dibujada con 135 y su cuello de 41): el tubo, más ancho que el tronco que lo recibe,
  // armaba un collar en la base del cuello (116 aristas de más de 20° y 20 de más de 40° en el tronco).
  it('altura 120 con el cuello del dueño: la base del cuello no arma un collar', () => {
    const body = createMannequin('male', { ...OWNER, height: 120 });
    const t = tpl('male');
    const P = body.positions;
    const tri = t.T.tri;
    // Aristas del tronco (sin brazo) por encima de los hombros que se cerraron contra la plantilla.
    const up = (v: number) => t.T.WA[v] === 0 && t.T.Y[v]! > t.T.levels.shoulder;
    const owner = new Map<number, number>();
    let n20 = 0;
    let n40 = 0;
    for (let k = 0; k < tri.length / 3; k++) {
      const vs = [tri[3 * k]!, tri[3 * k + 1]!, tri[3 * k + 2]!];
      if (!vs.every(up)) continue;
      for (let e = 0; e < 3; e++) {
        const key = Math.min(vs[e]!, vs[(e + 1) % 3]!) * t.T.uniqueCount + Math.max(vs[e]!, vs[(e + 1) % 3]!);
        const other = owner.get(key);
        if (other === undefined) {
          owner.set(key, k);
          continue;
        }
        const d =
          angle(normal(P, tri, other), normal(P, tri, k)) - angle(normal(t.P0, tri, other), normal(t.P0, tri, k));
        if (d > 20) n20++;
        if (d > 40) n40++;
      }
    }
    expect(n40).toBe(0);
    expect(n20).toBeLessThan(60);
  });
});

describe('lo que no se mide sale de la altura y el peso de la figura', () => {
  // Con los modelos de ANSUR que usan también los contornos, el pecho movía el muslo 30 % (ida y vuelta) y el cuello
  // 6 %, con el peso fijo. Ahora el cuello, el brazo y la espalda no lo mueven mientras el peso no avisa, y el pecho
  // apenas (≤ 2,5 %: el reparto de la panza usa el pecho y la entrepierna toca el anillo del muslo). Cuando el peso avisa
  // (un pecho enorme para ese peso), la figura usa más peso y las piernas crecen, nunca se achican.
  it.each(SEXES)('%s: cuello, pecho, brazo y espalda no mueven muslo ni pantorrilla', (sex) => {
    const d = BODY_DEFAULTS[sex];
    const body = createMannequin(sex, d);
    const R = body.template.rings;
    const legs = () => [loopLength(body.positions, R.thigh), loopLength(body.positions, R.calf)] as const;
    const ref = legs();
    const broken: string[] = [];
    for (const key of ['neck', 'chest', 'arm', 'back'] as const) {
      const tol = key === 'chest' ? 0.025 : 0.003;
      for (
        let v = BODY_LIMITS[key].min;
        v <= BODY_LIMITS[key].max;
        v += (BODY_LIMITS[key].max - BODY_LIMITS[key].min) / 16
      ) {
        const m = { ...d, [key]: v };
        body.deform(m);
        const [thigh, calf] = legs();
        const weighted = plausibleBody(sex, m).notices.some((n) => n.key === 'weight');
        const off = Math.abs(thigh / ref[0] - 1) > tol || Math.abs(calf / ref[1] - 1) > tol;
        if (weighted ? thigh < ref[0] * (1 - tol) : off) {
          broken.push(
            `${key} ${v.toFixed(1)}: muslo × ${(thigh / ref[0]).toFixed(3)}, pantorrilla × ${(calf / ref[1]).toFixed(3)}`,
          );
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('la figura por defecto no se corre sola', () => {
  // FRAME_AT_DEFAULTS (el "marco" del pecho) se midió una vez con la figura por defecto: si cambia la plantilla, el pecho
  // por defecto se correría sin que nada avise. Ancho y fondo del anillo del pecho (cm), ± 0,5 %.
  it.each([
    ['male', 32.178, 26.161],
    ['female', 26.994, 24.763],
  ] as const)('%s: ancho y fondo del pecho', (sex, width, depth) => {
    const body = createMannequin(sex);
    const P = body.positions;
    let x = 0;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const v of body.template.rings.chest.verts) {
      x = Math.max(x, Math.abs(P[3 * v]!));
      z0 = Math.min(z0, P[3 * v + 2]!);
      z1 = Math.max(z1, P[3 * v + 2]!);
    }
    expect(200 * x).toBeCloseTo(width, 0);
    expect(Math.abs((200 * x) / width - 1)).toBeLessThan(0.005);
    expect(Math.abs((100 * (z1 - z0)) / depth - 1)).toBeLessThan(0.005);
  });
});
