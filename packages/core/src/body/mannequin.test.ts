import { describe, expect, it, vi } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_LIMITS,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '../schemas/body';
import {
  clampBodyMeasures,
  createMannequin,
  getMannequinTemplate,
  hasMannequinTemplate,
  loadMannequinTemplate,
  mannequinZone,
  type Mannequin,
} from './mannequin';
import { loopLength, meshHead, pickLoop, refineMesh, signedVolume, sliceLoops, splineWeights } from './mannequin-mesh';
import { faceFy, lidLineY, lidU, lut, makeSdf, makeSpec, mouthT, upperLipH } from './mannequin-sdf';
import { shapePatterns } from './mannequin-shape';

// Los 7 cuerpos del banco de pruebas del prototipo (cm y kg).
const PRESETS = {
  m_base: ['male', { height: 175, weight: 78, neck: 38, chest: 100, arm: 33, waist: 88, back: 118 }],
  f_base: ['female', { height: 162, weight: 60, neck: 32, chest: 90, arm: 27, waist: 72, back: 100 }],
  m_heavy: ['male', { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 }],
  m_athletic: ['male', { height: 182, weight: 88, neck: 41, chest: 114, arm: 42, waist: 80, back: 134 }],
  m_slim: ['male', { height: 180, weight: 62, neck: 35, chest: 88, arm: 27, waist: 72, back: 104 }],
  f_heavy: ['female', { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 }],
  f_athletic: ['female', { height: 170, weight: 63, neck: 32, chest: 92, arm: 29, waist: 66, back: 104 }],
} satisfies Record<string, [BodySex, BodyMeasures]>;
// Error máximo aceptado entre lo pedido y lo que mide la malla, en %.
const TOLERANCE = { height: 0.2, neck: 0.5, chest: 0.5, waist: 0.5, arm: 0.5, back: 1 } as const;
const SEXES = ['male', 'female'] as const;
const KEYS = Object.keys(BODY_LIMITS) as (keyof BodyMeasures)[];

const allFinite = (values: Float32Array) => values.every(Number.isFinite);
// Tope de una tanda del armado (ms, en Node): ver el test de las tandas. Se puede pisar con MANIQUI_TANDA_MS para medir.
const MAX_SLICE_MS = Number(process.env.MANIQUI_TANDA_MS ?? 30);

// Presupuesto del armado (pendiente de aprobar por el dueño): menos de 105k triángulos y la plantilla en unos 750 ms
// en una PC (hombre; la mujer, unos 600; la vuelta 2, con la cara borrosa, 620 y 520), de 3 a 5 veces más en un celular
// de gama media. El tiempo no se testea (en CI varía demasiado): lo cuidan los triángulos y las evaluaciones del campo
// al mallar la cabeza (ver 'cara').
describe('plantilla del maniquí', () => {
  it.each(SEXES)('%s: sale bien armada, con menos de 105k triángulos, y queda en caché', (sex) => {
    const T = getMannequinTemplate(sex);
    expect(T.checks).toEqual([]);
    expect(T.triangleCount).toBeLessThan(105_000);
    expect(T.index.length).toBe(T.triangleCount * 3);
    expect(T.index.reduce((max, v) => Math.max(max, v), 0)).toBe(T.vertexCount - 1);
    expect(T.occlusion.length).toBe(T.vertexCount * 3);
    expect(T.volumeL).toBeGreaterThan(40); // caras hacia afuera y un cuerpo de volumen creíble
    expect(getMannequinTemplate(sex)).toBe(T);
  });

  it('armada en tandas da la misma plantilla, y un sexo fuera de la lista cuenta como masculino', async () => {
    expect(await loadMannequinTemplate('female')).toBe(getMannequinTemplate('female'));
    // Un valor viejo o nulo en tiempo de ejecución: las tres entradas tienen que coincidir (si no, el visor se queda esperando).
    const junk = null as unknown as BodySex;
    expect(hasMannequinTemplate(junk)).toBe(true);
    expect(await loadMannequinTemplate(junk)).toBe(getMannequinTemplate('male'));
    expect(getMannequinTemplate(junk)).toBe(getMannequinTemplate('male'));
  });

  // En un celular de gama media todo corre 4 a 6 veces más lento: un tramo de 40 ms sin soltar el hilo congela la
  // pantalla un cuarto de segundo mientras se arma la figura.
  it('armada en tandas, ningún tramo retiene el hilo más de unos milisegundos', async () => {
    vi.resetModules();
    const { loadMannequinTemplate: load } = await import('./mannequin');
    const slices: number[] = [];
    let resumed = 0;
    // Espía de la pausa: cada mensaje es una devolución del hilo; entre una y otra corre una tanda.
    class SpyChannel {
      port1 = { onmessage: null as (() => void) | null, close: () => {} };
      port2 = {
        postMessage: () => {
          slices.push(performance.now() - resumed);
          setImmediate(() => {
            resumed = performance.now();
            this.port1.onmessage?.();
          });
        },
        close: () => {},
      };
    }
    vi.stubGlobal('MessageChannel', SpyChannel);
    try {
      resumed = performance.now();
      const T = await load('male');
      expect(T.checks).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(slices.length).toBeGreaterThan(20);
    // Las tandas apuntan a 8 ms; el tope deja margen para una máquina de CI cargada.
    expect(Math.max(...slices)).toBeLessThan(MAX_SLICE_MS);
  });

  // Regresión del prototipo: entre los muslos quedaba una V hundida de más de 2 cm con un bultito en el fondo.
  it.each(SEXES)('%s: la entrepierna es lisa, sin relieve, y las piernas siguen separadas', (sex) => {
    const { X, Y, Z, H, vertexCount } = getMannequinTemplate(sex);
    let zMin = Infinity;
    let zMax = -Infinity;
    let gap = Infinity;
    for (let v = 0; v < vertexCount; v++) {
      const x = X[v]!;
      const f = Y[v]! / H;
      const z = Z[v]!;
      // Frente del pubis, entre los muslos.
      if (z > 0.03 && x < 0.04 && f > 0.455 && f < 0.48) {
        zMin = Math.min(zMin, z);
        zMax = Math.max(zMax, z);
      }
      // Cara interna de los muslos, debajo de la entrepierna.
      if (f > 0.33 && f < 0.43) gap = Math.min(gap, x);
    }
    expect(zMax - zMin).toBeLessThan(0.02); // el prototipo daba más de 2,6 cm
    expect(gap).toBeGreaterThan(0.008); // al menos 1,6 cm de luz entre los muslos
  });
});

describe('medidas pedidas contra medidas reales', () => {
  it.each(Object.entries(PRESETS))('%s', (_name, [sex, measures]) => {
    const real = createMannequin(sex, measures).measure();
    for (const key of Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]) {
      const error = (Math.abs(real[key] - measures[key]) / measures[key]) * 100;
      expect(error, `${key}: pedido ${measures[key]}, mide ${real[key].toFixed(2)}`).toBeLessThan(TOLERANCE[key]);
    }
  });

  // Fuera de los 7 cuerpos fijos: cuerpos al azar pero coherentes (todas las medidas acompañan a la corpulencia).
  // Las combinaciones contradictorias (espalda 60 con pecho 100) no entran acá: el maniquí las muestra saturadas.
  it.each(SEXES)('%s: 120 cuerpos al azar con medidas coherentes', (sex) => {
    const base = BODY_DEFAULTS[sex];
    const body = createMannequin(sex);
    let seed = 20261114;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const worst = { neck: 0, chest: 0, waist: 0, arm: 0, back: 0 };
    const keys = Object.keys(worst) as (keyof typeof worst)[];
    for (let i = 0; i < 120; i++) {
      const build = 0.82 + 0.5 * random(); // corpulencia general
      const measures = {
        ...base,
        height: Math.round(base.height * (0.9 + 0.2 * random())),
        weight: Math.round(base.weight * build * build * (0.92 + 0.16 * random())),
      };
      for (const key of keys) measures[key] = Math.round(base[key] * build * (0.93 + 0.14 * random()) * 2) / 2;
      body.deform(measures);
      const real = body.measure();
      for (const key of keys) {
        worst[key] = Math.max(worst[key], (Math.abs(real[key] - measures[key]) / measures[key]) * 100);
      }
    }
    for (const key of keys) expect(worst[key], key).toBeLessThan(TOLERANCE[key]);
  });
});

describe('interpolación entre nudos', () => {
  const knots = [0, 0.3, 0.35, 0.8, 1, 1.6];

  it('los pesos suman 1, no son negativos y sus derivadas son las de verdad', () => {
    const e = 1e-6;
    for (let s = 0.01; s < 1.59; s += 0.037) {
      const w = splineWeights(knots, s);
      const lo = splineWeights(knots, s - e);
      const hi = splineWeights(knots, s + e);
      expect(w[1] + w[2] + w[3] + w[4]).toBeCloseTo(1, 12);
      if (lo[0] !== hi[0]) continue; // justo sobre un nudo, los pesos de un lado y del otro son de tramos distintos
      for (let i = 1; i <= 4; i++) {
        expect(w[i]).toBeGreaterThanOrEqual(0); // nunca se pasa de largo: es un promedio de los nudos vecinos
        expect(w[i + 5]).toBeCloseTo((hi[i]! - lo[i]!) / (2 * e), 4);
      }
    }
  });

  it('al cruzar un nudo no hay salto de valor, de pendiente ni de curvatura', () => {
    // Valores cualesquiera en los nudos, con el casillero repetido en las puntas como en el maniquí.
    const K = [2, 2, 1, 3, 0.5, 2.5, 1, 1];
    const value = (s: number, derivative = false) => {
      const w = splineWeights(knots, s);
      const o = derivative ? 6 : 1;
      return w[o]! * K[w[0]]! + w[o + 1]! * K[w[0] + 1]! + w[o + 2]! * K[w[0] + 2]! + w[o + 3]! * K[w[0] + 3]!;
    };
    const e = 1e-4;
    for (const knot of knots.slice(1, -1)) {
      expect(value(knot + e) - value(knot - e)).toBeCloseTo(2 * e * value(knot, true), 6);
      const curvatureBelow = (value(knot - e, true) - value(knot - 3 * e, true)) / (2 * e);
      const curvatureAbove = (value(knot + 3 * e, true) - value(knot + e, true)) / (2 * e);
      expect(Math.abs(curvatureAbove - curvatureBelow)).toBeLessThan(0.05 * (1 + Math.abs(curvatureBelow)));
    }
  });
});

describe('deformación', () => {
  it.each(SEXES)('%s: es determinista y escribe siempre sobre los mismos buffers', (sex) => {
    const heavy = PRESETS.m_heavy[1];
    const slim = PRESETS.m_slim[1];
    const body = createMannequin(sex, heavy);
    const { positions, normals } = body;
    const first = { positions: positions.slice(), normals: normals.slice(), bounds: { ...body.bounds } };

    body.deform(heavy);
    expect(positions).toEqual(first.positions);
    expect(normals).toEqual(first.normals);

    // Pasar por otro cuerpo no deja rastro: no depende de lo que se deformó antes.
    body.deform(slim);
    expect(positions).not.toEqual(first.positions);
    expect(body.deform(heavy)).toEqual(first.bounds);
    expect(body.positions).toBe(positions);
    expect(positions).toEqual(first.positions);
    expect(normals).toEqual(first.normals);

    // Otra instancia del mismo sexo da lo mismo.
    expect(createMannequin(sex, heavy).positions).toEqual(first.positions);
  });

  it.each(SEXES)(
    '%s: con cada combinación de mínimos y máximos no hay NaN ni Infinity',
    (sex) => {
      const body = createMannequin(sex);
      const broken: string[] = [];
      for (let mask = 0; mask < 1 << KEYS.length; mask++) {
        const measures = Object.fromEntries(
          KEYS.map((key, bit) => [key, (mask >> bit) & 1 ? BODY_LIMITS[key].max : BODY_LIMITS[key].min]),
        ) as BodyMeasures;
        const bounds = body.deform(measures);
        const height = 100 * (bounds.yMax - bounds.yMin);
        const ok =
          allFinite(body.positions) &&
          allFinite(body.normals) &&
          Object.values(bounds).every(Number.isFinite) &&
          Object.values(body.measure()).every(Number.isFinite) &&
          Math.abs(height - measures.height) / measures.height < 0.005;
        if (!ok) broken.push(JSON.stringify(measures));
      }
      expect(broken).toEqual([]);
    },
    30_000,
  ); // ~2 s solo; en CI corre en paralelo con todo el monorepo y el tope de 5 s no alcanza

  // m_heavy y f_heavy tienen panza: ahí el fondo de adelante y el de atrás son muy distintos y se mezclan en el costado.
  it.each(['m_athletic', 'm_heavy', 'f_heavy'] as const)(
    '%s: las normales quedan unitarias y apuntan hacia afuera',
    (name) => {
      const [sex, measures] = PRESETS[name];
      const body = createMannequin(sex, measures);
      const { positions: P, normals: N } = body;
      const idx = body.template.index;
      // Normal geométrica acumulada por vértice, contra la normal analítica.
      const M = new Float64Array(P.length);
      for (let i = 0; i < idx.length; i += 3) {
        const a = 3 * idx[i]!;
        const b = 3 * idx[i + 1]!;
        const c = 3 * idx[i + 2]!;
        const ux = P[b]! - P[a]!;
        const uy = P[b + 1]! - P[a + 1]!;
        const uz = P[b + 2]! - P[a + 2]!;
        const vx = P[c]! - P[a]!;
        const vy = P[c + 1]! - P[a + 1]!;
        const vz = P[c + 2]! - P[a + 2]!;
        for (const o of [a, b, c]) {
          M[o] = M[o]! + uy * vz - uz * vy;
          M[o + 1] = M[o + 1]! + uz * vx - ux * vz;
          M[o + 2] = M[o + 2]! + ux * vy - uy * vx;
        }
      }
      // Cabeza y pies se mallan aparte y se solapan con el cuerpo: las tapas de cada pieza quedan escondidas dentro de
      // la otra y llevan a propósito la normal de la superficie de afuera (así la franja donde se cruzan se sombrea
      // igual). Solo esas no se ven: se saltean los vértices que quedan dentro de la otra pieza. La piel visible de la
      // franja del solape se mide aparte, con un tope más laxo (ahí las dos mallas se cruzan), para que no empeore sin
      // que nadie se entere.
      const { X, Y, Z, sp } = body.template;
      const { headLo, bodyHi, bodyLo, footHi } = sp.cuts;
      const field = makeSdf(sp);
      const other = (v: number) => {
        const y = Y[v]!;
        const neck = y > headLo - 0.008 && y < bodyHi + 0.008;
        if (!neck && !(y > bodyLo - 0.008 && y < footHi + 0.008)) return null;
        const own = field.sdf(X[v]!, y, Z[v]!, 1);
        const piece = field.sdf(X[v]!, y, Z[v]!, neck ? 4 : 5);
        // La pieza propia es aquella sobre cuya superficie está el vértice; adentro de la otra = escondido.
        return Math.abs(own) < Math.abs(piece) ? piece : own;
      };
      // [suma de errores (rad), cantidad] de la piel común y de la franja del solape.
      const err = { skin: { sum: 0, n: 0 }, band: { sum: 0, n: 0 } };
      let notUnit = 0;
      for (let i = 0; i < P.length; i += 3) {
        if (Math.abs(Math.hypot(N[i]!, N[i + 1]!, N[i + 2]!) - 1) > 1e-4) notUnit++;
        const d = other(i / 3);
        if (d !== null && d < -0.0005) continue;
        const l = Math.hypot(M[i]!, M[i + 1]!, M[i + 2]!) || 1;
        const cos = (M[i]! * N[i]! + M[i + 1]! * N[i + 1]! + M[i + 2]! * N[i + 2]!) / l;
        const acc = d === null ? err.skin : err.band;
        acc.sum += Math.acos(Math.min(1, Math.max(-1, cos)));
        acc.n++;
      }
      const deg = ({ sum, n }: { sum: number; n: number }) => ((sum / n) * 180) / Math.PI;
      expect(notUnit).toBe(0);
      expect(err.skin.n + err.band.n).toBeGreaterThan(0.95 * (P.length / 3));
      expect(deg(err.skin)).toBeLessThan(3); // error medio, en grados
      expect(deg(err.band)).toBeLessThan(10);
    },
  );

  // Regresión: con cuello grueso quedaba un cilindro más ancho que la cara, con un escalón debajo de la mandíbula
  // (se leía como un collarín ortopédico).
  it.each(SEXES)('%s: con cuello 55 y 70 el cuello no es más ancho que la mandíbula', (sex) => {
    const body = createMannequin(sex);
    const { Y, H, WA, vertexCount } = body.template;
    const widest = (lo: number, hi: number) => {
      let w = 0;
      for (let v = 0; v < vertexCount; v++) {
        const f = Y[v]! / H;
        if (WA[v] === 0 && f > lo && f < hi) w = Math.max(w, Math.abs(body.positions[3 * v]!));
      }
      return w;
    };
    for (const neck of [55, 70]) {
      body.deform({ ...BODY_DEFAULTS[sex], neck });
      // Cuello contra mandíbula (la franja queda por debajo de la oreja).
      expect(widest(0.845, 0.86), `cuello ${neck}`).toBeLessThanOrEqual(widest(0.888, 0.906));
      expect(Math.abs(body.measure().neck - neck) / neck).toBeLessThan(0.005);
    }
  });

  it('con datos imposibles acota a BODY_LIMITS o cae al valor por defecto', () => {
    const junk = { height: NaN, weight: Infinity, neck: -5, chest: 1e9, arm: 0, waist: NaN, back: 100 };
    expect(clampBodyMeasures('female', junk)).toEqual({
      height: 162,
      weight: 60,
      neck: BODY_LIMITS.neck.min,
      chest: BODY_LIMITS.chest.max,
      arm: BODY_LIMITS.arm.min,
      waist: 72,
      back: 100,
    });
    const body = createMannequin('female', junk);
    expect(allFinite(body.positions)).toBe(true);
    expect(allFinite(body.normals)).toBe(true);
  });
});

describe('forma por zona (músculo y grasa)', () => {
  const shapeWith = (levels: Partial<Record<BodyZone, { muscle?: number; fat?: number }>>): BodyShape =>
    Object.fromEntries(
      BODY_ZONES.map((zone) => [zone, { muscle: levels[zone]?.muscle ?? 0, fat: levels[zone]?.fat ?? 0 }]),
    ) as BodyShape;
  const everywhere = (muscle: number, fat: number) =>
    shapeWith(Object.fromEntries(BODY_ZONES.map((zone) => [zone, { muscle, fat }])));
  const CORNERS = [
    [-2, -2],
    [-2, 2],
    [2, -2],
    [2, 2],
  ] as const;
  const BODIES = {
    male: [PRESETS.m_base[1], PRESETS.m_heavy[1], PRESETS.m_athletic[1], PRESETS.m_slim[1]],
    female: [PRESETS.f_base[1], PRESETS.f_heavy[1], PRESETS.f_athletic[1]],
  } as const;
  const maxShift = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i]!)), 0);

  it.each(SEXES)('%s: la forma neutra da exactamente lo mismo que sin forma', (sex) => {
    const measures = sex === 'male' ? PRESETS.m_athletic[1] : PRESETS.f_heavy[1];
    const plain = createMannequin(sex, measures);
    const body = createMannequin(sex, measures, BODY_SHAPE_NEUTRAL);
    expect(body.positions).toEqual(plain.positions);
    expect(body.normals).toEqual(plain.normals);
    expect(body.bounds).toEqual(plain.bounds);
    // Volver a la neutra (o a ninguna) después de una forma extrema no deja rastro.
    body.deform(measures, everywhere(2, -2));
    expect(body.positions).not.toEqual(plain.positions);
    body.deform(measures, shapeWith({}));
    expect(body.positions).toEqual(plain.positions);
    expect(body.normals).toEqual(plain.normals);
    body.deform(measures, everywhere(-2, 2));
    body.deform(measures);
    expect(body.positions).toEqual(plain.positions);
    expect(body.normals).toEqual(plain.normals);
  });

  // Pecho, panza y brazo se miden: la forma cambia la figura pero el calibrador deja los perímetros donde estaban.
  it.each(SEXES)('%s: con los extremos de cada zona y con formas al azar las medidas siguen en tolerancia', (sex) => {
    let seed = 20261115;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const level = () => Math.floor(random() * 5) - 2;
    const shapes: BodyShape[] = [];
    for (const zone of BODY_ZONES)
      for (const [muscle, fat] of CORNERS) shapes.push(shapeWith({ [zone]: { muscle, fat } }));
    for (const [muscle, fat] of CORNERS) shapes.push(everywhere(muscle, fat));
    for (let i = 0; i < 12; i++) {
      shapes.push(shapeWith(Object.fromEntries(BODY_ZONES.map((z) => [z, { muscle: level(), fat: level() }]))));
    }
    const body = createMannequin(sex);
    const failures: string[] = [];
    let moved = 0;
    for (const measures of BODIES[sex]) {
      body.deform(measures);
      const neutral = body.positions.slice();
      for (const shape of shapes) {
        body.deform(measures, shape);
        moved = Math.max(moved, maxShift(body.positions, neutral));
        const real = body.measure();
        for (const key of Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]) {
          const error = (Math.abs(real[key] - measures[key]) / measures[key]) * 100;
          if (!(error < TOLERANCE[key])) failures.push(`${key} ${error.toFixed(2)} % con ${JSON.stringify(shape)}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(moved).toBeGreaterThan(0.01); // y la forma se nota: algún punto se corre más de 1 cm
  });

  it.each(SEXES)('%s: con forma también es determinista', (sex) => {
    const heavy = PRESETS.m_heavy[1];
    const slim = PRESETS.m_slim[1];
    const shape = shapeWith({
      chest: { muscle: 2 },
      abdomen: { fat: 1 },
      arms: { muscle: -1, fat: 2 },
      legs: { fat: -2 },
    });
    const body = createMannequin(sex, heavy, shape);
    const first = { positions: body.positions.slice(), normals: body.normals.slice() };
    body.deform(slim, everywhere(-2, -2));
    body.deform(heavy, shape);
    expect(body.positions).toEqual(first.positions);
    expect(body.normals).toEqual(first.normals);
    expect(createMannequin(sex, heavy, shape).positions).toEqual(first.positions);
  });

  it.each(SEXES)(
    '%s: formas extremas con medidas en los topes, o niveles basura, no dan NaN',
    (sex) => {
      const body = createMannequin(sex);
      const broken: string[] = [];
      const check = (label: string) => {
        const ok =
          allFinite(body.positions) &&
          allFinite(body.normals) &&
          Object.values(body.bounds).every(Number.isFinite) &&
          Object.values(body.measure()).every(Number.isFinite);
        if (!ok) broken.push(label);
      };
      for (let mask = 0; mask < 1 << KEYS.length; mask += 3) {
        const measures = Object.fromEntries(
          KEYS.map((key, bit) => [key, (mask >> bit) & 1 ? BODY_LIMITS[key].max : BODY_LIMITS[key].min]),
        ) as BodyMeasures;
        for (const [muscle, fat] of CORNERS) {
          body.deform(measures, everywhere(muscle, fat));
          check(`${JSON.stringify(measures)} ${muscle}/${fat}`);
        }
      }
      // Un payload viejo o roto en tiempo de ejecución: se acota o cuenta como 0.
      const junk = {
        chest: { muscle: NaN, fat: 99 },
        abdomen: { muscle: '2', fat: -Infinity },
      } as unknown as BodyShape;
      body.deform(BODY_DEFAULTS[sex], junk);
      check('basura');
      const clamped = body.positions.slice();
      body.deform(BODY_DEFAULTS[sex], shapeWith({ chest: { fat: 2 }, abdomen: { muscle: 2 } }));
      expect(body.positions).toEqual(clamped);
      expect(broken).toEqual([]);
    },
    30_000,
  ); // ~3 s solo: con la carga del CI se pasaba del tope de 5 s

  // Regresión: un patrón cortado a una altura donde todavía no valía 0 dejaba una raya de normales rotas alrededor de
  // la cadera (el gradiente se mide con muestras a 1 mm). Sobre líneas verticales que pasan por la piel, la pendiente
  // de los patrones no puede saltar: sin cortes no pasa de 0,25; con aquel corte daba 2,4.
  it.each(SEXES)('%s: los patrones de forma no tienen saltos', (sex) => {
    const { sp, X, Y, Z, WA, vertexCount } = getMannequinTemplate(sex);
    const { trunk, arm } = shapePatterns({
      sp,
      torsoCz: (y) => lut(sp.torso.cz, sp.torso.s0, sp.torso.inv, y),
      legCx: (y) => lut(sp.leg.cx, sp.leg.s0, sp.leg.inv, y),
      legCz: (y) => lut(sp.leg.cz, sp.leg.s0, sp.leg.inv, y),
      czAt: (t) => lut(sp.armCz.tab, sp.armCz.s0, sp.armCz.inv, t),
    });
    const a = new Float64Array(8);
    const b = new Float64Array(8);
    const step = 2e-4;
    let worst = 0;
    for (let v = 0; v < vertexCount; v += 37) {
      const fn = WA[v]! > 0.5 ? arm : trunk;
      let y = Y[v]! - 0.05;
      fn(X[v]!, y, Z[v]!, a);
      for (let k = 0; k < 500; k++) {
        y += step;
        fn(X[v]!, y, Z[v]!, b);
        for (let i = 0; i < 8; i++) worst = Math.max(worst, Math.abs(b[i]! - a[i]!) / step);
        a.set(b);
      }
    }
    expect(worst).toBeLessThan(0.25);
  });

  // Las piernas no se miden: la forma cambia su volumen (hasta un 12 % del contorno en ±2).
  it.each(SEXES)('%s: piernas con más músculo o más grasa crecen, con menos se afinan', (sex) => {
    const measures = BODY_DEFAULTS[sex];
    const body = createMannequin(sex, measures);
    const legCm = (b: Mannequin, f: number) => {
      const y = f * (b.bounds.yMax - b.bounds.yMin);
      const lp = pickLoop(b.positions, sliceLoops(b.positions, b.template.index, null, 0, y, 0, 0, 1, 0), 0.09, y, 0);
      return lp ? 100 * loopLength(b.positions, lp) : 0;
    };
    for (const kind of ['muscle', 'fat'] as const) {
      for (const f of [0.4, 0.205]) {
        const cm = [-2, -1, 0, 1, 2].map((lv) => {
          body.deform(measures, shapeWith({ legs: { [kind]: lv } }));
          return legCm(body, f);
        });
        for (let i = 1; i < cm.length; i++) expect(cm[i], `${kind} a ${f}`).toBeGreaterThan(cm[i - 1]!);
        const grow = cm[4]! / cm[2]! - 1;
        const shrink = 1 - cm[0]! / cm[2]!;
        expect(grow, `${kind} a ${f}`).toBeGreaterThan(0.05);
        expect(grow, `${kind} a ${f}`).toBeLessThan(0.13);
        expect(shrink, `${kind} a ${f}`).toBeGreaterThan(0.05);
        expect(shrink, `${kind} a ${f}`).toBeLessThan(0.13);
      }
    }
  });
});

describe('zonas para resaltar', () => {
  it.each(SEXES)('%s: cada medida y cada ajuste de forma marcan una parte del cuerpo, entre 0 y 1', (sex) => {
    const T = getMannequinTemplate(sex);
    for (const key of [...KEYS, ...BODY_ZONES]) {
      const zone = mannequinZone(T, key);
      expect(zone.length).toBe(T.vertexCount);
      expect(zone.every((w) => w >= 0 && w <= 1)).toBe(true);
      // Altura y peso son de todo el cuerpo: no pintan ninguna zona.
      if (key === 'height' || key === 'weight') expect(zone.every((w) => w === 0)).toBe(true);
      else expect(zone.some((w) => w > 0.3)).toBe(true);
      expect(mannequinZone(T, key)).toBe(zone);
    }
    // El cuello no pinta por debajo de los hombros ni la panza por fuera del abdomen.
    const neck = mannequinZone(T, 'neck');
    const waist = mannequinZone(T, 'waist');
    let stray = 0;
    for (let v = 0; v < T.vertexCount; v++) {
      const f = T.Y[v]! / T.H;
      if (f < 0.8 && neck[v] !== 0) stray++;
      if ((f > 0.7 || f < 0.5) && waist[v] !== 0) stray++;
    }
    expect(stray).toBe(0);
    // Las piernas no pintan el tronco ni los brazos el cuerpo.
    const legs = mannequinZone(T, 'legs');
    const arms = mannequinZone(T, 'arms');
    for (let v = 0; v < T.vertexCount; v++) {
      if (T.Y[v]! / T.H > 0.5 && legs[v] !== 0) stray++;
      if (T.WA[v] === 0 && arms[v] !== 0) stray++;
    }
    expect(stray).toBe(0);
  });
});

describe('cara', () => {
  // Campo de la cabeza en su marco (m de cabeza de hombre) y el z del frente de la cara en (x, y), por bisección.
  const headField = (sex: BodySex) => {
    const sp = makeSpec(sex);
    const S = makeSdf(sp);
    const [, oy, oz] = sp.headO;
    const f = (x: number, y: number, z: number) => S.sdf(x * sp.hs, oy + y * sp.hs, oz + z * sp.hs, 4) / sp.hs;
    const front = (x: number, y: number) => {
      let hi = 0.16;
      let lo = hi;
      while (f(x, y, lo) > 0) lo -= 0.002;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (f(x, y, mid) > 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    };
    return { sp, f, front };
  };

  // La cabeza se malla espejando la mitad x >= 0: una pieza del costado que llega al medio sin unirse con su espejo
  // quiebra el campo en x = 0 y deja una raya vertical (pasaba en el mentón y bajo la nariz). Pendiente de un solo lado
  // en x = 0, por extrapolación de dos pasos: en una superficie lisa es casi 0 aunque la curva sea cerrada (la nariz).
  it.each(SEXES)('%s: la cara es lisa en el medio, sin raya vertical', (sex) => {
    const { f, front } = headField(sex);
    let worst = 0;
    for (let y = -0.11; y <= 0.03; y += 0.004) {
      const z = front(0, y);
      const h = 0.0005;
      const g1 = f(h, y, z) - f(0, y, z);
      const g2 = f(2 * h, y, z) - f(0, y, z);
      worst = Math.max(worst, Math.abs((4 * g1 - g2) / (2 * h)));
    }
    expect(worst).toBeLessThan(0.01);
  });

  // De perfil la nariz es lo que más sobresale y la boca y el mentón van quedando atrás, como en la referencia: con el
  // mentón casi a plomo con la punta (8 a 13 mm), la cara se veía chata, con el mentón adelantado.
  it.each(SEXES)('%s: de perfil la punta de la nariz pasa al mentón por lo menos 1,2 cm', (sex) => {
    const { sp, front } = headField(sex);
    let tip = -Infinity;
    for (let y = -0.015; y > -0.05; y -= 0.0025) tip = Math.max(tip, front(0, y));
    const mm = 1000 * sp.hs * (tip - front(0, sp.head.chin[1]));
    expect(mm).toBeGreaterThan(sex === 'male' ? 15 : 12);
    expect(mm).toBeLessThan(24); // y sin caricatura: un mentón que se esconde se lee igual de raro
  });

  // Ojos poco hondos (el dueño: nada de cuencas de calavera): del arco de la ceja al centro del ojo, entre 1 y 6 mm.
  it.each(SEXES)('%s: la cuenca del ojo es poco honda', (sex) => {
    const { sp, front } = headField(sex);
    const { eyeX, eyeY, browY } = sp.head;
    const depth = front(eyeX, browY + 0.004) - front(eyeX, eyeY);
    expect(depth).toBeGreaterThan(0.001);
    expect(depth).toBeLessThan(0.006);
  });

  // Rasgos nítidos pero de hondura moderada (la vuelta 2 era borrosa, la 1 inquietante): la línea de los párpados, la
  // raya de la boca y el borde del labio de arriba se marcan entre 0,5 y 2 mm en unos pocos milímetros, y la nariz
  // arranca debajo del plano de la ceja (antes salía de la frente).
  it.each(SEXES)('%s: párpados, boca y raíz de la nariz marcados con hondura moderada', (sex) => {
    const { sp, front } = headField(sex);
    const hd = sp.head;
    // y del marco de la cabeza a una altura t sobre la raya de la boca (la cara de la mujer está estirada debajo de los ojos)
    const yOfT = (x: number, t: number) => {
      let a = -0.11;
      let b = -0.03;
      for (let i = 0; i < 50; i++) {
        const m = (a + b) / 2;
        if (mouthT(hd, x, faceFy(hd, m)) < t) a = m;
        else b = m;
      }
      return (a + b) / 2;
    };
    const groove = (x: number, y: number, yUp: number, yDown: number) =>
      (front(x, yUp) + front(x, yDown)) / 2 - front(x, y);
    for (const u of [-0.5, 0, 0.5]) {
      const x = hd.eyeX + 0.0005 + u * hd.eyeW;
      const y = lidLineY(hd, u);
      const lid = groove(x, y, y + 0.002, y - 0.002);
      expect(lid, `párpado u=${u}`).toBeGreaterThan(0.0005);
      expect(lid, `párpado u=${u}`).toBeLessThan(0.002);
    }
    for (const x of [0, 0.008]) {
      const line = groove(x, yOfT(x, 0), yOfT(x, 0.002), yOfT(x, -0.002));
      expect(line, `raya x=${x}`).toBeGreaterThan(0.0006);
      expect(line, `raya x=${x}`).toBeLessThan(0.002);
      const vU = upperLipH(hd, x);
      const border = front(x, yOfT(x, vU - 0.0012)) - front(x, yOfT(x, vU + 0.0013));
      expect(border, `borde x=${x}`).toBeGreaterThan(0.0006);
      expect(border, `borde x=${x}`).toBeLessThan(0.002);
    }
    // La raíz (lo más hondo entre el entrecejo y el puente) queda a la altura del pliegue del párpado, no de los ojos.
    const root = Math.min(...[0, 0.003, 0.006, 0.009, 0.012].map((y) => front(0, y)));
    expect(front(0, 0.015) - root).toBeGreaterThan(0.0008); // entrecejo sobre la raíz
    expect(front(0, -0.01) - root).toBeGreaterThan(0.002); // y el puente, más afuera
    // De frente el puente se ve desde la raíz: a la altura de los ojos ya sobresale de la cara entre los ojos.
    expect(front(0, 0) - front(0.01, 0)).toBeGreaterThan(0.002);
  });

  // Emparejar la malla de la cabeza ya partida (unos 25 000 vértices, 16 evaluaciones cada uno) sumaba un tercio al
  // armado de la plantilla: se empareja la gruesa y de los vértices nuevos solo se apoya cada uno con un paso de Newton.
  it.each(SEXES)('%s: la cabeza se malla dentro del presupuesto de evaluaciones del campo', (sex) => {
    const sp = makeSpec(sex);
    const S = makeSdf(sp);
    let n = 0;
    const steps = meshHead(sp, (x, y, z) => {
      n++;
      return S.sdf(x, y, z, 4);
    });
    let r = steps.next();
    while (!r.done) r = steps.next();
    expect(n).toBeLessThan(230_000);
    expect(r.value.index.length / 3).toBeLessThan(48_000);
  });

  // Sobre una malla de 0,9 mm una línea de 2 mm salía serruchada: a lo largo de la línea de los párpados y de la raya de
  // la boca la plantilla tiene que estar partida fina, y lejos de los rasgos (la mejilla) seguir gruesa, o no alcanzan
  // los triángulos.
  it.each(SEXES)('%s: párpados y boca mallados fino, la mejilla no', (sex) => {
    const T = getMannequinTemplate(sex);
    const { X, Y, Z, SGN, index, sp } = T;
    const hd = sp.head;
    const [, oy, oz] = sp.headO;
    const lid: number[] = [];
    const mouth: number[] = [];
    const cheek: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t]!;
      const b = index[t + 1]!;
      const c = index[t + 2]!;
      const hx = Math.abs(SGN[a]! * X[a]! + SGN[b]! * X[b]! + SGN[c]! * X[c]!) / 3 / sp.hs;
      const hy = ((Y[a]! + Y[b]! + Y[c]!) / 3 - oy) / sp.hs;
      if (((Z[a]! + Z[b]! + Z[c]!) / 3 - oz) / sp.hs < 0.06) continue;
      const len = (p: number, q: number) =>
        Math.hypot(SGN[p]! * X[p]! - SGN[q]! * X[q]!, Y[p]! - Y[q]!, Z[p]! - Z[q]!) / sp.hs;
      const edge = Math.max(len(a, b), len(b, c), len(c, a));
      const u = lidU(hd, hx);
      if (u * u < 0.6 && Math.abs(hy - lidLineY(hd, u)) < 0.0006) lid.push(edge);
      if ((hx / hd.mouthW) ** 2 < 0.6 && Math.abs(mouthT(hd, hx, faceFy(hd, hy))) < 0.0006) mouth.push(edge);
      if (Math.abs(hx - 0.045) < 0.004 && Math.abs(hy + 0.055) < 0.006) cheek.push(edge);
    }
    const median = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1]!;
    expect(lid.length).toBeGreaterThan(50);
    expect(mouth.length).toBeGreaterThan(50);
    expect(median(lid)).toBeLessThan(0.0008);
    expect(median(mouth)).toBeLessThan(0.0008);
    expect(median(cheek)).toBeGreaterThan(0.0025);
  });
});

describe('refineMesh', () => {
  // Octaedro de lado a lado 2, caras hacia afuera. Partir las cuatro caras de x > 0 deja 16 triángulos ahí y parte en
  // dos las cuatro vecinas (cada una comparte una arista partida): sin vértices colgados ni caras dadas vuelta.
  it('parte solo lo marcado, sin vértices colgados ni caras al revés', () => {
    const pos = Float32Array.of(1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1);
    const index = Uint32Array.of(0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 4, 2, 1, 3, 4, 1, 5, 3, 1, 2, 5);
    const steps = refineMesh({ pos, index }, (x) => x > 0);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const m = r.value;
    expect(m.index.length / 3).toBe(16 + 8);
    const nv = m.pos.length / 3;
    const uses = new Map<number, number>();
    for (let t = 0; t < m.index.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = m.index[t + k]!;
        const b = m.index[t + ((k + 1) % 3)]!;
        const key = Math.min(a, b) * nv + Math.max(a, b);
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
    expect([...uses.values()].every((n) => n === 2)).toBe(true);
    // Los puntos nuevos caen sobre las caras: el volumen (con signo) no cambia.
    expect(signedVolume(m.pos, m.index)).toBeCloseTo(signedVolume(pos, index), 6);
    expect(signedVolume(pos, index)).toBeCloseTo(4 / 3, 6);
  });

  // Un triángulo sin marcar que comparte dos aristas con marcados se parte entero (si no, quedaba uno largo y finito
  // con un vértice colgado), y su otro vecino se parte en dos. Plano: el área no cambia y solo el borde queda suelto.
  it('cierra: el que queda con dos aristas partidas se parte entero', () => {
    const pos = Float32Array.of(0, 0, 0, 2, 0, 0, 1, 2, 0, 1, -2, 0, 3, 2, 0, -1, 2, 0);
    const index = Uint32Array.of(0, 1, 2, 1, 0, 3, 2, 1, 4, 0, 2, 5);
    const steps = refineMesh({ pos, index }, (x, y) => y < -0.3 || x > 1.6);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const m = r.value;
    expect(m.index.length / 3).toBe(4 + 4 + 4 + 2);
    const nv = m.pos.length / 3;
    const uses = new Map<number, number>();
    let area = 0;
    for (let t = 0; t < m.index.length; t += 3) {
      const [a, b, c] = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!];
      area +=
        ((m.pos[3 * b]! - m.pos[3 * a]!) * (m.pos[3 * c + 1]! - m.pos[3 * a + 1]!) -
          (m.pos[3 * c]! - m.pos[3 * a]!) * (m.pos[3 * b + 1]! - m.pos[3 * a + 1]!)) /
        2;
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const key = Math.min(p, q) * nv + Math.max(p, q);
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
    expect(area).toBeCloseTo(8, 6); // todas del mismo lado: ninguna dada vuelta
    // Borde de afuera: 2 + 2 aristas de los marcados, partidas (8), y las 2 del vecino de abajo.
    expect([...uses.values()].filter((n) => n === 1).length).toBe(10);
    expect([...uses.values()].every((n) => n <= 2)).toBe(true);
  });
});
