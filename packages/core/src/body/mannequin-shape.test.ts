import { describe, expect, it } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_ZONES,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '../schemas/body';
import { createMannequin, getMannequinTemplate, mannequinZone } from './mannequin';
import { loopLength } from './mannequin-mesh';

const SEXES = ['male', 'female'] as const;
const KINDS = ['muscle', 'fat'] as const;
const HEAVY = {
  male: { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 },
  female: { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 },
} satisfies Record<BodySex, BodyMeasures>;
const only = (zone: BodyZone, kind: (typeof KINDS)[number], level: number): BodyShape =>
  Object.fromEntries(
    BODY_ZONES.map((z) => [z, { muscle: 0, fat: 0, ...(z === zone ? { [kind]: level } : {}) }]),
  ) as BodyShape;

describe('forma por zona: que se note', () => {
  // Pecho y cintura se miden: lo que un patrón suma al perímetro en la cinta, el calibrador lo saca achicando toda la
  // región. Antes la grasa del abdomen sumaba 14 mm por nivel y la del pecho 9: la panza quedaba como una pantalla de
  // lámpara y el pecho se aplanaba arriba. El lóbulo de atrás de cada patrón lo devuelve.
  it.each(SEXES)('%s: los patrones de pecho y abdomen casi no cambian el perímetro de su cinta', (sex) => {
    const T = getMannequinTemplate(sex);
    const P0 = new Float32Array(T.vertexCount * 3);
    for (let v = 0; v < T.vertexCount; v++) P0.set([T.SGN[v]! * T.X[v]!, T.Y[v]!, T.Z[v]!], 3 * v);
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
        for (let s = 0; s < 2 * T.vertexCount; s++) {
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
  // Abdomen y busto, que en el celular se veían sutiles, piden 6 mm.
  it.each(SEXES)('%s: cada nivel de cada zona corre la superficie lo suficiente para verse', (sex) => {
    const body = createMannequin(sex);
    const T = body.template;
    const weak: string[] = [];
    for (const zone of BODY_ZONES) {
      const w = mannequinZone(T, zone);
      const min = zone === 'abdomen' || (zone === 'chest' && sex === 'female') ? 0.006 : 0.0035;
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
          if (body.template.WA[v] === 0 && Math.abs(P[3 * v]!) < 0.012 && Math.abs(f - 0.72) < 0.006) {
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
    const aL = T.sp.female ? 0.93 : 1;
    const arm = (lo: number, hi: number, pick: (v: number) => number) => {
      let best = -Infinity;
      for (let v = 0; v < T.vertexCount; v++) {
        if (T.WA[v]! > 0.99 && T.AT[v]! / aL >= lo && T.AT[v]! / aL < hi) best = Math.max(best, pick(v));
      }
      return best;
    };
    const P = body.positions;
    const series = (kind: (typeof KINDS)[number], lo: number, hi: number, pick: (v: number) => number) =>
      [-2, -1, 0, 1, 2].map((level) => {
        body.deform(BODY_DEFAULTS[sex], only('arms', kind, level));
        return arm(lo, hi, pick);
      });
    const shoulder = series('muscle', 0.06, 0.11, (v) => Math.abs(P[3 * v]!));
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
      for (let v = 0; v < T.vertexCount; v++) {
        if (T.WA[v]! > 0.99 && T.AT[v]! > T.sp.tWrist + 0.03) x = Math.max(x, Math.abs(body.positions[3 * v]!));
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
        expect(Math.abs(step), `${kind} ${i - 3}→${i - 2}`).toBeLessThan(0.006);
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
