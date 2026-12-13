import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  bodyExtrasFor,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyShapeZones,
  type BodyZone,
} from '../schemas/body';
import {
  createMannequin,
  getMannequinTemplate,
  mannequinAsset,
  mannequinZone,
  setMannequinModel,
  type Mannequin,
} from './mannequin';
import { hullPerimeterAtY, loopLength, pickLoop, sliceLoops } from './mannequin-mesh';
import { bustLobeAt, bustOffset } from './mannequin-shape';

const SEXES = ['male', 'female'] as const;
for (const sex of SEXES) {
  const b = readFileSync(mannequinAsset(sex, 'model'));
  setMannequinModel(sex, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
const KINDS = ['muscle', 'fat'] as const;
const HEAVY = {
  male: { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 },
  female: { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 },
} satisfies Record<BodySex, BodyMeasures>;
const only = (zone: BodyZone, kind: (typeof KINDS)[number], level: number): BodyShape =>
  Object.fromEntries(
    BODY_ZONES.map((z) => [z, { muscle: 0, fat: 0, ...(z === zone ? { [kind]: level } : {}) }]),
  ) as BodyShapeZones;
// Una sola parte de "Más partes" en ese nivel, sin ajustes por zona (o con los que se pasen).
const extra = (part: BodyExtra, level: number, zones: BodyShape = BODY_SHAPE_NEUTRAL): BodyShape => ({
  ...zones,
  extras: { glutes: 0, hips: 0, calves: 0, bust: 0, [part]: level },
});

describe('forma por zona: que se note', () => {
  // Pecho y cintura se miden: lo que un patrón suma al perímetro en la cinta, el calibrador lo saca achicando toda la
  // región. Antes la grasa del abdomen sumaba 14 mm por nivel y la del pecho 9: la panza quedaba como una pantalla de
  // lámpara y el pecho se aplanaba arriba. El lóbulo de atrás de cada patrón lo devuelve.
  it.each(SEXES)('%s: los patrones de pecho y abdomen casi no cambian el perímetro de su cinta', (sex) => {
    const T = getMannequinTemplate(sex);
    const P0 = new Float32Array(T.uniqueCount * 3);
    for (let v = 0; v < T.uniqueCount; v++) P0.set([T.SGN[v]! * T.X[v]!, T.Y[v]!, T.Z[v]!], 3 * v);
    const grown: string[] = [];
    for (const [zone, ring] of [
      [0, T.rings.chest],
      [1, T.rings.waist],
    ] as const) {
      for (const [kind, h] of [
        ['músculo', T.shape.hm],
        ['grasa', T.shape.hf],
      ] as const) {
        // Un nivel, corrido a lo largo de la normal como en apply (el tronco solo en x y z).
        const P = P0.slice();
        for (let s = 0; s < 2 * T.uniqueCount; s++) {
          if (T.shape.zi[s] !== zone) continue;
          const v = s >> 1;
          P[3 * v] = P0[3 * v]! + T.SGN[v]! * h[s]! * T.N0[3 * v]!;
          P[3 * v + 2] = P0[3 * v + 2]! + h[s]! * T.N0[3 * v + 2]!;
        }
        const mm = 1000 * (loopLength(P, ring) - ring.len0);
        if (!(Math.abs(mm) < 2.5)) grown.push(`${BODY_ZONES[zone]} ${kind}: ${mm.toFixed(1)} mm`);
      }
    }
    expect(grown).toEqual([]);
  });

  // En el tamaño del celular (343x300) 1 cm de cuerpo son ~3 píxeles: menos de 3,5 mm por nivel no se ve. El abdomen,
  // además, tiene que cambiar el ancho (de frente se ve el costado): con solo la panza, de frente los niveles eran iguales.
  // El abdomen, que en el celular se veía sutil, pide 6 mm. (El busto ya no es de la grasa del pecho: va en "Más partes".)
  it.each(SEXES)('%s: cada nivel de cada zona corre la superficie lo suficiente para verse', (sex) => {
    const body = createMannequin(sex);
    const T = body.template;
    const weak: string[] = [];
    for (const zone of BODY_ZONES) {
      const w = mannequinZone(T, zone);
      const min = zone === 'abdomen' ? 0.006 : 0.0035;
      for (const kind of KINDS) {
        let prev: Float32Array | null = null;
        for (let level = -2; level <= 2; level++) {
          body.deform(BODY_DEFAULTS[sex], only(zone, kind, level));
          const P = body.positions;
          if (prev) {
            let all = 0;
            let wide = 0;
            for (let v = 0; v < T.vertexCount; v++) {
              if (w[v]! < 0.5) continue;
              const dx = Math.abs(P[3 * v]!) - Math.abs(prev[3 * v]!);
              const d = Math.hypot(dx, P[3 * v + 1]! - prev[3 * v + 1]!, P[3 * v + 2]! - prev[3 * v + 2]!);
              all = Math.max(all, d);
              wide = Math.max(wide, Math.abs(dx));
            }
            const step = `${zone} ${kind} ${level - 1}→${level}`;
            if (all < min) weak.push(`${step}: ${(1000 * all).toFixed(1)} mm`);
            if (zone === 'abdomen' && wide < 0.005) weak.push(`${step} de frente: ${(1000 * wide).toFixed(1)} mm`);
          }
          prev = P.slice();
        }
      }
    }
    expect(weak).toEqual([]);
  });

  // El lóbulo que devuelve el perímetro del pecho iba todo atrás: con +2 la espalda alta se hundía hasta 13 mm en la
  // columna (y con -2 salía). Repartido en costados y espalda, la espalda se corre poco por nivel.
  it.each(SEXES)('%s: un nivel de pecho corre poco la espalda', (sex) => {
    const far: string[] = [];
    for (const m of [BODY_DEFAULTS[sex], HEAVY[sex]]) {
      const body = createMannequin(sex, m);
      const back = () => {
        const P = body.positions;
        const { yMin, yMax } = body.bounds;
        let z = 0;
        for (let v = 0; v < body.template.vertexCount; v++) {
          const f = (P[3 * v + 1]! - yMin) / (yMax - yMin);
          if (
            v < body.template.uniqueCount &&
            body.template.WA[v] === 0 &&
            Math.abs(P[3 * v]!) < 0.012 &&
            Math.abs(f - 0.72) < 0.006
          ) {
            z = Math.min(z, P[3 * v + 2]!);
          }
        }
        return z;
      };
      for (const kind of KINDS) {
        const z = [-2, -1, 0, 1, 2].map((level) => {
          body.deform(m, only('chest', kind, level));
          return back();
        });
        for (let i = 1; i < z.length; i++) {
          const mm = 1000 * Math.abs(z[i]! - z[i - 1]!);
          if (!(mm < 3.5)) far.push(`${m.chest} ${kind} ${i - 3}→${i - 2}: ${mm.toFixed(1)} mm`);
        }
      }
    }
    expect(far).toEqual([]);
  });

  // El brazo se mide en el bíceps y la espalda con el contorno a la altura del deltoides: antes el calibrador se comía
  // la forma y más músculo metía el borde del hombro (2,3 mm por nivel), y más grasa casi no llenaba atrás (0,9 mm).
  it.each(SEXES)('%s: más músculo saca el hombro y más grasa llena la parte de atrás del brazo', (sex) => {
    const body = createMannequin(sex);
    const T = body.template;
    // A lo largo del brazo, en la escala de referencia de los patrones (codo 0,3).
    const arm = (lo: number, hi: number, pick: (v: number) => number) => {
      let best = -Infinity;
      for (let v = 0; v < T.uniqueCount; v++) {
        const t = T.armT(T.AT[v]!);
        if (T.WA[v]! > 0.99 && t >= lo && t < hi) best = Math.max(best, pick(v));
      }
      return best;
    };
    const P = body.positions;
    const series = (kind: (typeof KINDS)[number], lo: number, hi: number, pick: (v: number) => number) =>
      [-2, -1, 0, 1, 2].map((level) => {
        body.deform(BODY_DEFAULTS[sex], only('arms', kind, level));
        return arm(lo, hi, pick);
      });
    // Debajo de lo más ancho del hombro: ahí se mide la espalda y el calibrador no lo deja crecer.
    const shoulder = series('muscle', 0.08, 0.13, (v) => Math.abs(P[3 * v]!));
    const back = series('fat', 0.12, 0.22, (v) => -P[3 * v + 2]!);
    for (let i = 1; i < 5; i++) {
      expect(shoulder[i]! - shoulder[i - 1]!, `músculo ${i - 3}→${i - 2}`).toBeGreaterThan(0.002);
      expect(back[i]! - back[i - 1]!, `grasa ${i - 3}→${i - 2}`).toBeGreaterThan(0.002);
    }
  });

  // La pose del brazo es la del cuerpo sin forma: la forma del brazo no la mueve (antes, en un cuerpo con panza, un
  // nivel menos de grasa en el brazo abría la mano 2 cm, como un pingüino, y uno más la cerraba contra la cadera).
  it.each(SEXES)('%s con mucha panza: la mano no salta con la forma del brazo', (sex) => {
    const m = HEAVY[sex];
    const body = createMannequin(sex, m);
    const T = body.template;
    const handX = () => {
      let x = 0;
      for (let v = 0; v < T.uniqueCount; v++) {
        if (T.WA[v]! > 0.99 && T.AT[v]! > T.tWrist + 0.03) x = Math.max(x, Math.abs(body.positions[3 * v]!));
      }
      return x;
    };
    for (const kind of KINDS) {
      const x = [-2, -1, 0, 1, 2].map((level) => {
        body.deform(m, only('arms', kind, level));
        return handX();
      });
      for (let i = 1; i < x.length; i++) {
        const step = x[i]! - x[i - 1]!;
        // Con 9 mm de tope: en la mujer con mucha panza el brazo va abierto y la altura donde se mide la espalda cae
        // sobre el deltoides, que corre un poco el hombro (antes eran 2 cm por nivel).
        expect(Math.abs(step), `${kind} ${i - 3}→${i - 2}`).toBeLessThan(0.009);
        // Más grasa en el brazo no puede cerrar la mano contra la cadera.
        if (kind === 'fat') expect(step, `${kind} ${i - 3}→${i - 2}`).toBeGreaterThan(-0.0005);
      }
    }
  });

  // Con mucha panza: la grasa +2 la saca de perfil, redonda, y el bajo vientre la acompaña (antes se hundía hasta 14 mm
  // debajo de la panza y dejaba un borde duro).
  it.each(SEXES)('%s con mucha panza: grasa +2 saca panza sin hundir el bajo vientre', (sex) => {
    const m = HEAVY[sex];
    const body = createMannequin(sex, m);
    const front = (lo: number, hi: number) => {
      const P = body.positions;
      const { yMin, yMax } = body.bounds;
      let z = -Infinity;
      for (let i = 0; i < P.length; i += 3) {
        const f = (P[i + 1]! - yMin) / (yMax - yMin);
        if (f >= lo && f < hi && Math.abs(P[i]!) < 0.04) z = Math.max(z, P[i + 2]!);
      }
      return z;
    };
    const belly0 = front(0.57, 0.64);
    const low0 = [0.44, 0.47, 0.5, 0.53].map((f) => front(f, f + 0.01));
    body.deform(m, only('abdomen', 'fat', 2));
    expect(front(0.57, 0.64) - belly0).toBeGreaterThan(0.015);
    for (const [i, f] of [0.44, 0.47, 0.5, 0.53].entries()) {
      expect(front(f, f + 0.01) - low0[i]!, `a ${f}`).toBeGreaterThan(-0.005);
    }
  });
});

describe('"Más partes": glúteos, cadera, pantorrillas y busto', () => {
  // El busto cae sobre la cinta del pecho, que se mide: para cada nivel, su lóbulo de costados y espalda devuelve el
  // contorno de la cinta (apoyada en lo que sobresale, como una cinta de verdad). El busto se corre con su campo.
  it('female: en cada nivel, el lóbulo del busto deja la cinta del pecho de la plantilla igual', () => {
    const T = getMannequinTemplate('female');
    const P = new Float32Array(T.uniqueCount * 3);
    const o = new Float64Array(3);
    for (let level = -2; level <= 2; level++) {
      const lobe = bustLobeAt(T.shape.bustLobes, level);
      for (let v = 0; v < T.uniqueCount; v++) {
        const d = lobe * T.shape.hb[v]!;
        bustOffset(T.shape.bust, v, level, o);
        P.set(
          [T.SGN[v]! * (T.X[v]! + d * T.N0[3 * v]! + o[0]!), T.Y[v]! + o[1]!, T.Z[v]! + d * T.N0[3 * v + 2]! + o[2]!],
          3 * v,
        );
      }
      const mm = 1000 * (hullPerimeterAtY(P, T.tri, T.chestT, T.levels.chest) - T.chest0);
      expect(Math.abs(mm), `nivel ${level}`).toBeLessThan(2.5);
    }
    expect(bustLobeAt(T.shape.bustLobes, 1)).toBeLessThan(0); // más busto, tórax más angosto
    expect(bustLobeAt(T.shape.bustLobes, -1)).toBeGreaterThan(0);
  });

  // Con -2 queda casi plano y con +2 se nota claramente más grande. La mitad del cambio la compensa el tórax y la otra
  // mitad cambia el contorno de la figura (el número guardado no cambia). La punta avanza ~0,9 cm por nivel: antes eran
  // 1,5 cm porque se afilaba como un cono; ahora el volumen también va al polo de abajo y al costado.
  it('female: con -2 el busto casi desaparece, con +2 crece y el contorno cambia menos que el busto', () => {
    const m = BODY_DEFAULTS.female;
    const body = createMannequin('female', m);
    const T = body.template;
    const w = mannequinZone(T, 'bust');
    const front = () => {
      let z = -Infinity;
      for (let v = 0; v < T.uniqueCount; v++) if (w[v]! > 0.5) z = Math.max(z, body.positions[3 * v + 2]!);
      return z;
    };
    const tip = [-2, 0, 2].map((level) => {
      body.deform(m, extra('bust', level));
      return { z: front(), chest: body.measure().chest };
    });
    expect(tip[2]!.z - tip[0]!.z).toBeGreaterThan(0.03);
    expect(tip[1]!.chest).toBeCloseTo(m.chest, 0);
    expect(tip[2]!.chest).toBeGreaterThan(m.chest);
    expect(tip[2]!.chest).toBeLessThan(m.chest * 1.08);
    expect(tip[0]!.chest).toBeLessThan(m.chest);
    expect(tip[0]!.chest).toBeGreaterThan(m.chest * 0.94);
  });

  // En el celular (343x300) menos de 3,5 mm por nivel no se ve; el busto, como el pecho de la mujer, pide 6. Y más de
  // 15 mm por nivel ya es caricatura. Cada parte se mide en la vista donde se ve: la cadera de frente (ancho), los
  // glúteos y el busto de perfil (fondo), las pantorrillas en cualquiera. Y crece con el nivel.
  it.each(SEXES)('%s: cada nivel de cada parte se nota en su vista, crece con el nivel y no es caricatura', (sex) => {
    const failures: string[] = [];
    for (const m of [BODY_DEFAULTS[sex], HEAVY[sex]]) {
      const body = createMannequin(sex, m);
      const T = body.template;
      const legCm = () => {
        const y = 0.205 * (body.bounds.yMax - body.bounds.yMin);
        const lp = pickLoop(body.positions, sliceLoops(body.positions, T.tri, null, 0, y, 0, 0, 1, 0), 0.09, y, 0);
        return lp ? 1000 * loopLength(body.positions, lp) : 0; // mm de contorno
      };
      for (const part of bodyExtrasFor(sex)) {
        const w = mannequinZone(T, part);
        const zone = (pick: (v: number) => number, core = 0.5) => {
          let best = -Infinity;
          for (let v = 0; v < T.uniqueCount; v++) if (w[v]! > core && T.WA[v] === 0) best = Math.max(best, pick(v));
          return best;
        };
        const P = body.positions;
        // Lo que crece: el ancho de la cadera, el fondo de los glúteos hacia atrás y del busto hacia adelante, y el
        // contorno de la pantorrilla.
        const grows = {
          hips: () => zone((v) => Math.abs(P[3 * v]!)),
          glutes: () => zone((v) => -P[3 * v + 2]!),
          // El núcleo del busto: en la mujer pesada, con el busto en -2 y -1 lo más saliente de la zona entera era su
          // borde de abajo (la panza, w = 0,56), que no es busto. Desde que la espalda se calibra con los brazos al
          // costado, ese borde se corre 0,2 mm hacia atrás de -2 a -1 y el busto (que sí crece) no se veía.
          bust: () => zone((v) => P[3 * v + 2]!, 0.9),
          calves: legCm,
        }[part];
        const min = part === 'bust' ? 0.006 : 0.0035;
        let prev: Float32Array | null = null;
        let before = -Infinity;
        for (let level = -2; level <= 2; level++) {
          body.deform(m, extra(part, level));
          const size = grows();
          if (prev) {
            let all = 0;
            let seen = 0;
            for (let v = 0; v < T.uniqueCount; v++) {
              if (w[v]! < 0.5) continue;
              const dx = Math.abs(P[3 * v]!) - Math.abs(prev[3 * v]!);
              const dz = P[3 * v + 2]! - prev[3 * v + 2]!;
              all = Math.max(all, Math.hypot(dx, P[3 * v + 1]! - prev[3 * v + 1]!, dz));
              seen = Math.max(seen, Math.abs(part === 'hips' ? dx : part === 'calves' ? Math.hypot(dx, dz) : dz));
            }
            const step = `${m.weight} kg ${part} ${level - 1}→${level}`;
            if (seen < min) failures.push(`${step}: ${(1000 * seen).toFixed(1)} mm en su vista`);
            // El busto escala lo que ya sobresale (en un cuerpo pesado, varios centímetros por nivel).
            const cap = part === 'bust' ? 0.04 : 0.02;
            if (all > cap) failures.push(`${step}: ${(1000 * all).toFixed(1)} mm, de más`);
            if (!(size > before)) failures.push(`${step}: no crece`);
          }
          prev = P.slice();
          before = size;
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('male: el busto se ignora y da exactamente la figura sin forma', () => {
    const plain = createMannequin('male', HEAVY.male);
    const body = createMannequin('male', HEAVY.male, extra('bust', 2));
    expect(body.positions).toEqual(plain.positions);
    expect(body.normals).toEqual(plain.normals);
  });

  // La mano cuelga al lado de la cadera: con la cadera +2 (y los muslos con grasa +2) el brazo se abre lo que crece el
  // costado. Antes, en el hombre pesado, la mano se metía 8 mm en la cadera.
  it.each(SEXES)('%s: con más cadera la mano no se acerca a la cadera', (sex) => {
    const gap = (body: Mannequin) => {
      const T = body.template;
      const P = body.positions;
      const side = new Map<number, number>(); // por franja de 1 cm: lo más ancho del cuerpo sin brazos
      for (let v = 0; v < T.uniqueCount; v++) {
        if (T.WA[v] !== 0) continue;
        const b = Math.round(P[3 * v + 1]! / 0.01);
        side.set(b, Math.max(side.get(b) ?? 0, Math.abs(P[3 * v]!)));
      }
      let g = Infinity;
      for (let v = 0; v < T.uniqueCount; v++) {
        if (T.WA[v]! < 0.99 || T.AT[v]! < T.tWrist - 0.02) continue;
        const s = side.get(Math.round(P[3 * v + 1]! / 0.01));
        if (s !== undefined) g = Math.min(g, Math.abs(P[3 * v]!) - s);
      }
      return g;
    };
    for (const m of [BODY_DEFAULTS[sex], HEAVY[sex]]) {
      const body = createMannequin(sex, m);
      for (const zones of [BODY_SHAPE_NEUTRAL, only('legs', 'fat', 2)]) {
        body.deform(m, extra('hips', 0, zones));
        const before = gap(body);
        body.deform(m, extra('hips', 2, zones));
        expect(gap(body), `${m.weight} kg`).toBeGreaterThan(before - 0.0005);
      }
    }
  });
});

// Corte de perfil del busto, como en la investigación del 15/11/2026: el plano x = x0 corta los triángulos y, por cada
// milímetro de altura desde y0, queda lo más adelantado (z), suavizado con una gaussiana de 3 mm.
function frontProfile(P: Float32Array, tri: Uint32Array, x0: number, y0: number, n: number): Float64Array {
  const raw = new Float64Array(n).fill(-Infinity);
  const pts: number[] = [];
  for (let i = 0; i < tri.length; i += 3) {
    pts.length = 0;
    for (let k = 0; k < 3; k++) {
      const a = 3 * tri[i + k]!;
      const b = 3 * tri[i + ((k + 1) % 3)]!;
      const sa = P[a]! - x0;
      const sb = P[b]! - x0;
      if (sa < 0 !== sb < 0) {
        const u = sa / (sa - sb);
        pts.push(P[a + 1]! + u * (P[b + 1]! - P[a + 1]!), P[a + 2]! + u * (P[b + 2]! - P[a + 2]!));
      }
    }
    if (pts.length !== 4 || pts[0] === pts[2]) continue;
    const [ya, za, yb, zb] = (pts[0]! < pts[2]! ? pts : [pts[2]!, pts[3]!, pts[0]!, pts[1]!]) as [
      number,
      number,
      number,
      number,
    ];
    for (let j = Math.max(0, Math.ceil((ya - y0) * 1000)); j <= Math.min(n - 1, (yb - y0) * 1000); j++) {
      raw[j] = Math.max(raw[j]!, za + ((y0 + j / 1000 - ya) / (yb - ya)) * (zb - za));
    }
  }
  const out = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let s = 0;
    let w = 0;
    for (let k = -9; k <= 9; k++) {
      const z = raw[j + k];
      if (z === undefined || !Number.isFinite(z)) continue;
      s += Math.exp(-(k * k) / 18) * z;
      w += Math.exp(-(k * k) / 18);
    }
    out[j] = s / w;
  }
  return out;
}

type BustProfile = {
  x: number;
  tipZ: number;
  tipY: number;
  cap: number;
  proj: number;
  foldY: number;
  shelf: number;
  turn: number;
  upperSag: number;
};

// Métricas del perfil por la punta (lo más adelantado del pecho), o por x0: el radio del círculo que mejor ajusta el
// último centímetro y medio de la punta, cuánto sobresale de la cuerda entre el pliegue y donde arranca arriba
// (proyección), cuánto del polo de abajo mira hacia abajo (más de 65° de la vertical: el "estante"), cuánto gira el
// contorno en el pliegue (±1,2 cm alrededor de lo más cóncavo debajo de la punta) y cuánto se aparta el polo de arriba
// de la cuerda entre la punta y donde arranca (+ = abombado), dividido por esa cuerda.
function bustProfile(body: Mannequin, x0?: number): BustProfile {
  const P = body.positions;
  const T = body.template;
  const H = body.bounds.yMax - body.bounds.yMin;
  let x = 0;
  let yTip = 0;
  let best = -Infinity;
  for (let v = 0; v < T.uniqueCount; v++) {
    const f = (P[3 * v + 1]! - body.bounds.yMin) / H;
    if (P[3 * v]! > 0.02 && P[3 * v]! < 0.13 && f > 0.66 && f < 0.78 && P[3 * v + 2]! > best) {
      best = P[3 * v + 2]!;
      x = P[3 * v]!;
      yTip = P[3 * v + 1]!;
    }
  }
  if (x0 !== undefined) x = x0;
  const y0 = yTip - 0.12;
  const z = frontProfile(P, T.tri, x, y0, 260);
  const deg = (j: number) => (Math.atan((z[j + 1]! - z[j - 1]!) * 500) * 180) / Math.PI;
  const concave = (j: number) => z[j + 1]! - 2 * z[j]! + z[j - 1]!;
  const argmax = (lo: number, hi: number, f: (j: number) => number) => {
    let at = lo;
    for (let j = lo; j < hi; j++) if (f(j) > f(at)) at = j;
    return at;
  };
  const iA = argmax(70, 170, (j) => z[j]!);
  const iL = argmax(Math.max(2, iA - 100), iA - 15, concave);
  const iU = argmax(iA + 30, Math.min(258, iA + 120), concave);
  let shelf = 0;
  for (let j = iL; j < iA; j++) if (deg(j) > 65) shelf += 0.001;
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = iL - 12; j <= iL + 12; j++) {
    lo = Math.min(lo, deg(j));
    hi = Math.max(hi, deg(j));
  }
  // Círculo por mínimos cuadrados (ajuste algebraico: 2ay + 2bz + c = y² + z²) a lo que está a menos de 1,5 cm de la punta.
  const S = [new Float64Array(4), new Float64Array(4), new Float64Array(4)];
  for (let j = 0; j < 260; j++) {
    if (z[j]! < z[iA]! - 0.015) continue;
    const y = y0 + j / 1000;
    const r = [2 * y, 2 * z[j]!, 1];
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) S[a]![b] = S[a]![b]! + r[a]! * r[b]!;
      S[a]![3] = S[a]![3]! + r[a]! * (y * y + z[j]! * z[j]!);
    }
  }
  for (let a = 0; a < 3; a++) {
    for (let b = a + 1; b < 3; b++) {
      const f = S[b]![a]! / S[a]![a]!;
      for (let c = a; c < 4; c++) S[b]![c] = S[b]![c]! - f * S[a]![c]!;
    }
  }
  const sol = [0, 0, 0];
  for (let a = 2; a >= 0; a--) {
    let s = S[a]![3]!;
    for (let b = a + 1; b < 3; b++) s -= S[a]![b]! * sol[b]!;
    sol[a] = s / S[a]![a]!;
  }
  const cap = Math.sqrt(sol[2]! + sol[0]! ** 2 + sol[1]! ** 2);
  // Distancia (con signo, + hacia adelante) de cada punto j del contorno a la cuerda entre i y k.
  const off = (i: number, k: number, j: number) =>
    ((j - i) * (z[i]! - z[k]!) + (z[j]! - z[i]!) * (k - i)) / 1000 / Math.hypot((k - i) / 1000, z[k]! - z[i]!);
  let upperSag = 0;
  for (let j = iA; j <= iU; j++) if (Math.abs(off(iA, iU, j)) > Math.abs(upperSag)) upperSag = off(iA, iU, j);
  let proj = 0;
  for (let j = iL; j <= iU; j++) proj = Math.max(proj, off(iL, iU, j));
  const len = Math.hypot((iU - iA) / 1000, z[iU]! - z[iA]!);
  return {
    x,
    tipZ: z[iA]!,
    tipY: y0 + iA / 1000,
    cap,
    proj,
    foldY: y0 + iL / 1000,
    shelf,
    turn: hi - lo,
    upperSag: upperSag / len,
  };
}

describe('busto: la forma de perfil (redondo, sin cono, sin estante)', () => {
  const ATHLETIC = { height: 170, weight: 63, neck: 32, chest: 92, arm: 29, waist: 66, back: 104 };
  // Pecho 101 con 165 cm y 62 kg: el busto que dan las medidas es 0,7 (con +2 llega al nivel 2,35); la pesada lleva el
  // tope, 0,8. Antes salían 0,8 y 0,7 del pecho/espalda; ahora el tórax es la espalda que ANSUR espera para esa altura y
  // ese peso (bustFromMeasures).
  const TOP = { height: 165, weight: 62, neck: 32, chest: 101, arm: 28, waist: 70, back: 100 };

  // Antes, en +2 la punta avanzaba 6 cm, subía 0,8 y su radio bajaba de 4,7 a 3,2 cm (un cono), abajo quedaba un estante
  // de 4 cm que miraba al piso y el contorno giraba 85° en el pliegue; en la figura pesada, aun sin tocar el control.
  // Ahora crece redondeándose, baja un poco, el polo de arriba no se abomba y el pliegue se ablanda.
  it.each([
    ['base', BODY_DEFAULTS.female],
    ['atlética', ATHLETIC],
    ['pesada', HEAVY.female],
    ['pecho/espalda 1,01', TOP],
  ] as const)('%s: más busto agranda el radio de la punta, baja un poco y no deja estante ni pliegue duro', (_, m) => {
    const body = createMannequin('female', m);
    const at = [0, 1, 2].map((level) => {
      body.deform(m, extra('bust', level));
      return bustProfile(body);
    });
    const [p0, p1, p2] = at as [BustProfile, BustProfile, BustProfile];
    // La punta nunca se afila: el radio crece con el nivel y no se achica al lado de lo que sobresale (el cono daba 0,3
    // veces el de 0; ahora, de 0,74 a 0,9).
    expect(p1.cap).toBeGreaterThan(p0.cap);
    expect(p2.cap).toBeGreaterThan(p1.cap);
    expect(p2.cap / p2.proj).toBeGreaterThan(0.7 * (p0.cap / p0.proj));
    // Se nota (más de 1,5 cm de perfil en +2), pero no avanza como un cono.
    expect(p2.tipZ - p0.tipZ).toBeGreaterThan(0.015);
    expect(p2.tipZ - p0.tipZ).toBeLessThan(0.03);
    // La punta baja (de 0,6 a 1 cm en +2) y no se corre al costado más de 1 cm. El pliegue relleno queda más abajo (lo
    // más cóncavo, hasta 3 cm en el caso extremo), pero no cuelga como una bolsa.
    expect(p2.tipY - p0.tipY).toBeLessThan(-0.005);
    expect(Math.abs(p2.x - p0.x)).toBeLessThan(0.01);
    expect(p2.foldY - p0.foldY).toBeGreaterThan(-0.035);
    // Sin estante en ningún nivel; el pliegue no se endurece (en la pesada ya giraba 50° sin tocar el control).
    for (const p of at) expect(p.shelf).toBeLessThan(0.002);
    expect(p1.turn).toBeLessThan(Math.min(58, p0.turn + 1));
    expect(p2.turn).toBeLessThan(Math.min(65, p0.turn + 1));
    // Recto arriba, redondo abajo: el polo de arriba no se abomba más que en 0 (antes, como un implante).
    expect(p2.upperSag).toBeLessThan(p0.upperSag + 0.01);
  });

  // Con -2 queda casi plano y el pliegue apenas gira: sin la rayita dura (antes 18°). La pesada no: su panza sale más
  // que el busto aplanado y este corte no encuentra la punta.
  it.each([
    ['base', BODY_DEFAULTS.female],
    ['atlética', ATHLETIC],
    ['pecho/espalda 1,01', TOP],
  ] as const)('%s, -2 y -1: casi plano, con el pliegue suave y la punta más redonda', (_, m) => {
    const body = createMannequin('female', m);
    const p0 = bustProfile(body);
    body.deform(m, extra('bust', -1));
    const p1 = bustProfile(body, p0.x);
    body.deform(m, extra('bust', -2));
    const p2 = bustProfile(body, p0.x);
    expect(p0.tipZ - p2.tipZ).toBeGreaterThan(0.015);
    expect(p1.turn).toBeLessThan(30);
    expect(p2.turn).toBeLessThan(12);
    expect(p2.cap).toBeGreaterThan(p0.cap);
    expect(p2.shelf).toBe(0);
  });

  it('los dos lados son iguales', () => {
    const body = createMannequin('female', BODY_DEFAULTS.female, extra('bust', 2));
    const p = bustProfile(body);
    const right = frontProfile(body.positions, body.template.tri, p.x, p.tipY - 0.12, 260);
    const mirrored = body.positions.map((v, i) => (i % 3 === 0 ? -v : v));
    const left = frontProfile(mirrored, body.template.tri, p.x, p.tipY - 0.12, 260);
    let worst = 0;
    for (let j = 0; j < 260; j++) worst = Math.max(worst, Math.abs(right[j]! - left[j]!));
    expect(worst).toBeLessThan(1e-4);
  });
});
