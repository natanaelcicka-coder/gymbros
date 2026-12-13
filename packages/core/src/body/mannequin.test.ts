import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_EXTRAS,
  BODY_LIMITS,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyShapeZones,
  type BodyZone,
} from '../schemas/body';
import { ANSUR } from './anthro';
import {
  bustFromMeasures,
  createMannequin,
  getMannequinTemplate,
  hasMannequinTemplate,
  loadMannequinTemplate,
  mannequinAsset,
  mannequinZone,
  setMannequinModel,
  type Mannequin,
} from './mannequin';
import { loopLength, pickLoop, signedVolume, sliceLoops, splineWeights } from './mannequin-mesh';
import { parseBodyModel } from './mannequin-model';
import { extraPatterns, shapePatterns } from './mannequin-shape';
import { plausibleBody, simulateBody } from './plausibility';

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
// Las 8 típicas de la auditoría del 15/11/2026.
const TYPICAL: [string, BodySex, BodyMeasures][] = [
  ['m-alto-flaco', 'male', { height: 195, weight: 72, neck: 36, chest: 92, arm: 28, waist: 76, back: 110 }],
  ['m-bajo-pesado', 'male', { height: 160, weight: 95, neck: 42, chest: 112, arm: 35, waist: 112, back: 120 }],
  ['m-musculoso', 'male', { height: 178, weight: 90, neck: 42, chest: 115, arm: 40, waist: 82, back: 132 }],
  ['m-con-panza', 'male', { height: 172, weight: 92, neck: 41, chest: 108, arm: 33, waist: 110, back: 120 }],
  ['f-alta-flaca', 'female', { height: 180, weight: 58, neck: 30, chest: 84, arm: 24, waist: 64, back: 96 }],
  ['f-baja-pesada', 'female', { height: 150, weight: 85, neck: 37, chest: 110, arm: 35, waist: 102, back: 108 }],
  ['f-musculosa', 'female', { height: 168, weight: 66, neck: 33, chest: 94, arm: 31, waist: 68, back: 106 }],
  ['f-con-panza', 'female', { height: 160, weight: 78, neck: 35, chest: 104, arm: 31, waist: 100, back: 104 }],
];
// Las capturas del dueño (15/11/2026): su base y los 7 datos que guardó con los rangos de antes.
const OWNER: BodyMeasures = { height: 180, weight: 65.7, neck: 41, chest: 100, arm: 33, waist: 88, back: 118 };
const OWNER_CASES: [string, BodySex, BodyMeasures][] = [
  ['dueño', 'male', OWNER],
  ['dueño altura 230', 'male', { ...OWNER, height: 230 }],
  ['dueño altura 120', 'male', { ...OWNER, height: 120 }],
  ['dueño peso 30', 'male', { ...OWNER, weight: 30 }],
  ['dueño peso 300', 'male', { ...OWNER, weight: 300 }],
  ['dueño cuello 70', 'male', { ...OWNER, neck: 70 }],
  ['dueño espalda 75,5', 'male', { ...OWNER, back: 75.5 }],
  ['dueño espalda 200', 'male', { ...OWNER, back: 200 }],
];
// Combinaciones que no cierran: plausibleBody avisa y la figura dibuja el valor posible más cercano.
const CONTRADICTORY: [string, BodySex, BodyMeasures][] = [
  ...OWNER_CASES.slice(1),
  ['h espalda menor que el pecho', 'male', { ...PRESETS.m_base[1], chest: 110, back: 90 }],
  ['m espalda menor que el pecho', 'female', { ...PRESETS.f_base[1], chest: 100, back: 80 }],
  ['h cuello enorme', 'male', { height: 160, weight: 55, neck: 60, chest: 85, arm: 25, waist: 70, back: 100 }],
  ['m cuello enorme', 'female', { height: 150, weight: 45, neck: 55, chest: 78, arm: 22, waist: 60, back: 88 }],
  ['h peso alto, medidas chicas', 'male', { ...PRESETS.m_base[1], weight: 200 }],
  ['m peso alto, medidas chicas', 'female', { ...PRESETS.f_base[1], weight: 150 }],
  ['h peso bajo, medidas grandes', 'male', { ...PRESETS.m_base[1], weight: 45, chest: 120, waist: 110 }],
];
// Error máximo aceptado entre lo dibujado y lo que mide la malla, en %.
const TOLERANCE = { height: 0.2, neck: 0.5, chest: 0.5, waist: 0.5, arm: 0.5, back: 1 } as const;
const SEXES = ['male', 'female'] as const;
const KEYS = Object.keys(BODY_LIMITS) as (keyof BodyMeasures)[];
const drawn = (sex: BodySex, m: BodyMeasures) => plausibleBody(sex, m).draw;

const allFinite = (values: Float32Array) => values.every(Number.isFinite);
// Tope de una tanda del armado (ms, en Node): ver el test de las tandas. Se puede pisar con MANIQUI_TANDA_MS para medir.
const MAX_SLICE_MS = Number(process.env.MANIQUI_TANDA_MS ?? 30);

// En el navegador el modelo se baja con fetch; acá se lee del disco, de la misma dirección.
const modelBytes = (sex: BodySex) => {
  const b = readFileSync(mannequinAsset(sex, 'model'));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
for (const sex of SEXES) setMannequinModel(sex, modelBytes(sex));

// El tiempo no se testea (en CI varía demasiado): en una PC la plantilla se arma en ~200 ms y deformar lleva 4 a 10 ms.
describe('plantilla del maniquí', () => {
  it.each(SEXES)('%s: sale bien armada desde el modelo exportado y queda en caché', (sex) => {
    const T = getMannequinTemplate(sex);
    expect(T.checks).toEqual([]);
    expect(T.triangleCount).toBeLessThan(105_000);
    expect(T.index.length).toBe(T.triangleCount * 3);
    let max = 0;
    for (const v of T.index) max = Math.max(max, v);
    expect(max).toBe(T.vertexCount - 1);
    expect(T.occlusion.length).toBe(T.vertexCount * 3);
    expect(T.uv.length).toBe(T.vertexCount * 2);
    expect(T.volumeL).toBeGreaterThan(40); // caras hacia afuera y un cuerpo de volumen creíble
    expect(getMannequinTemplate(sex)).toBe(T);
  });

  // Las alturas de referencia salen de la malla: si un modelo nuevo las corre de lugar, las medidas mienten.
  it.each(SEXES)('%s: las alturas de referencia caen donde van', (sex) => {
    const { levels: L, H } = getMannequinTemplate(sex);
    const f = (y: number) => y / H;
    expect(f(L.knee)).toBeGreaterThan(0.25);
    expect(f(L.knee)).toBeLessThan(0.3);
    expect(f(L.crotch)).toBeGreaterThan(0.43);
    expect(f(L.crotch)).toBeLessThan(0.49);
    expect(f(L.waist)).toBeGreaterThan(0.58); // el ombligo
    expect(f(L.waist)).toBeLessThan(0.64);
    expect(f(L.chest)).toBeGreaterThan(0.69); // las tetillas, o justo debajo de la axila
    expect(f(L.chest)).toBeLessThan(0.74);
    expect(f(L.neck)).toBeGreaterThan(0.83);
    expect(f(L.neck)).toBeLessThan(0.87);
  });

  it('armada en tandas da la misma plantilla, y un sexo fuera de la lista cuenta como masculino', async () => {
    expect(await loadMannequinTemplate('female')).toBe(getMannequinTemplate('female'));
    // Un valor viejo o nulo en tiempo de ejecución: las tres entradas tienen que coincidir (si no, el visor se queda esperando).
    getMannequinTemplate('male'); // sin depender de que otro test ya la haya armado
    const junk = null as unknown as BodySex;
    expect(hasMannequinTemplate(junk)).toBe(true);
    expect(await loadMannequinTemplate(junk)).toBe(getMannequinTemplate('male'));
    expect(getMannequinTemplate(junk)).toBe(getMannequinTemplate('male'));
  });

  // En un celular de gama media todo corre 4 a 6 veces más lento: un tramo de 40 ms sin soltar el hilo congela la
  // pantalla un cuarto de segundo mientras se arma la figura.
  it('armada en tandas, ningún tramo retiene el hilo más de unos milisegundos', async () => {
    vi.resetModules();
    const fresh = await import('./mannequin');
    fresh.setMannequinModel('male', modelBytes('male'));
    const slices: number[] = [];
    const cpu = () => performance.now();
    let resumed = 0;
    // Espía de la pausa: cada mensaje es una devolución del hilo; entre una y otra corre una tanda.
    class SpyChannel {
      port1 = { onmessage: null as (() => void) | null, close: () => {} };
      port2 = {
        postMessage: () => {
          slices.push(cpu() - resumed);
          setImmediate(() => {
            resumed = cpu();
            this.port1.onmessage?.();
          });
        },
        close: () => {},
      };
    }
    vi.stubGlobal('MessageChannel', SpyChannel);
    try {
      resumed = cpu();
      const T = await fresh.loadMannequinTemplate('male');
      expect(T.checks).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(slices.length).toBeGreaterThan(8);
    // Las tandas apuntan a 8 ms; el tope deja margen para una máquina de CI cargada.
    // El percentil 90 y no el máximo: con turbo corriendo los paquetes en paralelo, alguna tanda suelta tardaba lo que
    // tardaban los otros procesos (39 ms con tope de 30) y el test fallaba de a ratos. El tiempo de CPU tampoco sirve:
    // suma los hilos del compilador y de la basura. Una tanda larga de verdad (un bucle sin pausas) igual pasa el tope
    // en casi todas.
    const sorted = [...slices].sort((a, b) => a - b);
    expect(sorted[Math.floor(0.9 * (sorted.length - 1))]).toBeLessThan(MAX_SLICE_MS);
  });

  it('sin el modelo cargado, pedir la plantilla de un tirón avisa en vez de colgarse', async () => {
    vi.resetModules();
    const fresh = await import('./mannequin');
    expect(() => fresh.getMannequinTemplate('female')).toThrow(/falta el modelo/);
  });
});

// El archivo del modelo viene de la propia app, pero igual se valida: un índice fuera de rango leería basura.
describe('lector del modelo', () => {
  it('rechaza un archivo corto, de otra versión, trunco o con índices fuera de rango', () => {
    const good = modelBytes('female');
    expect(parseBodyModel(good).nu).toBeGreaterThan(20_000);
    expect(() => parseBodyModel(new ArrayBuffer(10))).toThrow(/inválido/);
    const otherVersion = good.slice(0);
    new DataView(otherVersion).setUint16(4, 1, true); // la versión 1 no traía tangentes
    expect(() => parseBodyModel(otherVersion)).toThrow(/versión/);
    expect(() => parseBodyModel(good.slice(0, good.byteLength - 100))).toThrow(/inválido/);
    // El primer triángulo apunta a un vértice que no existe.
    const bad = good.slice(0);
    const dv = new DataView(bad);
    const nv = dv.getUint32(8, true);
    const nu = dv.getUint32(12, true);
    const align = (n: number) => n + (-n & 3);
    const triOffset = 64 + align(nu * 6) + align(nv * 4) + align(nv * 4) + align((nv - nu) * 2);
    dv.setUint16(triOffset, 65535, true);
    expect(() => parseBodyModel(bad)).toThrow(/triángulo/);
  });

  // Un número finito pero absurdo (un archivo dañado) dejaba al armado recorriendo kilómetros a pasos de 4 mm: 4 s
  // colgado y "Invalid array length". Ahora no pasa del lector.
  it('rechaza huesos y cajas fuera de un cuerpo humano', () => {
    const good = modelBytes('female');
    const dv0 = new DataView(good);
    const nv = dv0.getUint32(8, true);
    const nu = dv0.getUint32(12, true);
    const nt = dv0.getUint32(16, true);
    const nb = dv0.getUint16(22, true);
    const idx = (dv0.getUint16(6, true) & 1) === 1 ? 4 : 2;
    const align = (n: number) => n + (-n & 3);
    const boneOffset =
      64 + align(nu * 6) + align(nv * 4) + align(nv * 4) + align((nv - nu) * idx) + align(nt * 3 * idx) + 3 * align(nu);
    const farBone = good.slice(0);
    new DataView(farBone).setFloat32(boneOffset + 4 * (6 * (nb - 1) + 4), -1e7, true);
    expect(() => parseBodyModel(farBone)).toThrow(/huesos/);
    const nanBone = good.slice(0);
    new DataView(nanBone).setFloat32(boneOffset, Number.NaN, true);
    expect(() => parseBodyModel(nanBone)).toThrow(/huesos/);
    const badBox = good.slice(0);
    new DataView(badBox).setFloat32(48, 2.5, true); // alto de la caja distinto de la altura
    expect(() => parseBodyModel(badBox)).toThrow(/caja/);
    const zeroBox = good.slice(0);
    new DataView(zeroBox).setFloat32(44, 0, true);
    expect(() => parseBodyModel(zeroBox)).toThrow(/caja/);
  });

  // La figura ahora depende de una descarga: un corte pasajero se reintenta una vez, y si igual falla, el error dice
  // que es la red (el visor ofrece reintentar) y el próximo pedido vuelve a intentar.
  it('baja el modelo con un reintento y, si falla, avisa con MannequinLoadError sin quedar en caché', async () => {
    vi.resetModules();
    const model = await import('./mannequin-model');
    const good = modelBytes('male');
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls++;
      if (calls === 1) throw new TypeError('Failed to fetch');
      if (calls <= 3) return new Response('<html>Access</html>', { status: 200 });
      return new Response(good, { status: 200, headers: { 'content-length': String(good.byteLength) } });
    });
    try {
      // 1: corte; 2: llega HTML (sesión vencida): el reintento tampoco sirve.
      await expect(model.fetchMannequinModel('male')).rejects.toBeInstanceOf(model.MannequinLoadError);
      expect(calls).toBe(2);
      // No quedó en caché: el próximo pedido baja de nuevo (3: HTML otra vez, 4: el modelo).
      const seen: number[] = [];
      const parsed = await model.fetchMannequinModel('male', (f) => seen.push(f));
      expect(calls).toBe(4);
      expect(parsed.nu).toBeGreaterThan(20_000);
      expect(seen.at(-1)).toBe(1);
      // Ya bajado: la misma promesa, sin otra descarga.
      expect(await model.fetchMannequinModel('male')).toBe(parsed);
      expect(calls).toBe(4);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 10_000);
});

// deform() dibuja lo que dice plausibleBody (lo mismo que los avisos) y la malla mide eso. Un cuerpo real se dibuja tal cual.
describe('lo que mide la malla contra lo dibujado', () => {
  it.each(Object.entries(PRESETS))('%s', (_name, [sex, measures]) => {
    const real = createMannequin(sex, measures).measure();
    expect(drawn(sex, measures)).toEqual(measures);
    for (const key of Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]) {
      const error = (Math.abs(real[key] - measures[key]) / measures[key]) * 100;
      expect(error, `${key}: pedido ${measures[key]}, mide ${real[key].toFixed(2)}`).toBeLessThan(TOLERANCE[key]);
    }
  });

  // Antes la figura saturaba en silencio (espalda 75,5 medía 37 % de más). Ahora mide lo dibujado, y pasarle lo cargado
  // o lo ya proyectado da la misma figura (el visor le pasa lo cargado).
  it.each(CONTRADICTORY)('%s: mide lo dibujado y no lo pedido', (_name, sex, measures) => {
    const p = plausibleBody(sex, measures);
    expect(p.notices.some((n) => n.kind !== 'proportions')).toBe(true);
    const body = createMannequin(sex, measures);
    const real = body.measure();
    for (const key of Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]) {
      const error = (Math.abs(real[key] - p.draw[key]) / p.draw[key]) * 100;
      expect(error, `${key}: dibuja ${p.draw[key]}, mide ${real[key].toFixed(2)}`).toBeLessThan(TOLERANCE[key]);
    }
    expect(createMannequin(sex, p.draw).positions).toEqual(body.positions);
  });

  // Fuera de los 7 cuerpos fijos: cuerpos al azar pero coherentes (todas las medidas acompañan a la corpulencia).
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
      // Contra lo dibujado: el cuello de 25 de una mujer chica se dibuja con 26 (BODY_LIMITS).
      const asked = drawn(sex, measures);
      for (const key of keys) {
        worst[key] = Math.max(worst[key], (Math.abs(real[key] - asked[key]) / asked[key]) * 100);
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
    const { positions, normals, detail } = body;
    const first = {
      positions: positions.slice(),
      normals: normals.slice(),
      detail: detail.slice(),
      bounds: { ...body.bounds },
    };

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
    expect(detail).toEqual(first.detail);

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
          allFinite(body.detail) &&
          Object.values(bounds).every(Number.isFinite) &&
          Object.values(body.measure()).every(Number.isFinite) &&
          Math.abs(height - measures.height) / measures.height < 0.005;
        if (!ok) broken.push(JSON.stringify(measures));
      }
      expect(broken).toEqual([]);
    },
    30_000,
  ); // ~2 s solo; en CI corre en paralelo con todo el monorepo y el tope de 5 s no alcanza

  // Las normales salen de la malla deformada: unitarias, hacia afuera, iguales en los dos lados de cada costura de UV
  // (si no, cada costura se vería como una raya) y la del mapa de normales sigue a la malla.
  it.each(['m_athletic', 'm_heavy', 'f_heavy'] as const)(
    '%s: las normales quedan unitarias, hacia afuera y sin costuras',
    (name) => {
      const [sex, measures] = PRESETS[name];
      const body = createMannequin(sex, measures);
      const { positions: P, normals: N } = body;
      const T = body.template;
      expect(signedVolume(P, T.tri)).toBeGreaterThan(0);
      let notUnit = 0;
      for (let i = 0; i < N.length; i += 3) if (Math.abs(Math.hypot(N[i]!, N[i + 1]!, N[i + 2]!) - 1) > 1e-4) notUnit++;
      expect(notUnit).toBe(0);
      const nu = T.uniqueCount;
      for (let k = 0; k < T.dup.length; k += 97) {
        const a = 3 * (nu + k);
        const b = 3 * T.dup[k]!;
        expect([P[a], P[a + 1], P[a + 2], N[a], N[a + 1], N[a + 2]]).toEqual([
          P[b],
          P[b + 1],
          P[b + 2],
          N[b],
          N[b + 1],
          N[b + 2],
        ]);
      }
      // Hacia afuera: en el tronco, la normal apunta lejos del eje del cuerpo.
      let inward = 0;
      let n = 0;
      for (let v = 0; v < nu; v++) {
        if (T.WA[v] !== 0 || T.Y[v]! < T.levels.crotch + 0.05 || T.Y[v]! > T.levels.chest) continue;
        n++;
        if (P[3 * v]! * N[3 * v]! + P[3 * v + 2]! * N[3 * v + 2]! < 0) inward++;
      }
      expect(inward / n).toBeLessThan(0.02);
    },
  );

  // (El test de "cuello 55: el cuello no es más ancho que la mandíbula" hacía que la mandíbula siguiera al cuello, que
  // era el defecto: lo reemplaza "cuello: un tubo que no toca la cabeza ni los hombros" en mannequin-proportions.test.ts.)

  // Cómo se acota cada valor lo prueba plausibility.test.ts; acá, que la figura sea esa y sin NaN.
  it('con datos imposibles dibuja lo que dice plausibleBody, sin NaN', () => {
    const junk = { height: NaN, weight: Infinity, neck: -5, chest: 1e9, arm: 0, waist: NaN, back: 100 };
    const body = createMannequin('female', junk);
    expect(allFinite(body.positions)).toBe(true);
    expect(allFinite(body.normals)).toBe(true);
    expect(body.positions).toEqual(createMannequin('female', drawn('female', junk)).positions);
  });

  // La grasa suaviza el detalle fino (el mapa de normales) y el músculo lo marca; cabeza, manos y pies no cambian.
  it('el detalle fino se suaviza con mucha panza y se marca en un cuerpo atlético', () => {
    const mean = (b: Mannequin) => {
      const T = b.template;
      let s = 0;
      let n = 0;
      for (let v = 0; v < T.uniqueCount; v++) {
        if (T.RW[v]! > 0.9) {
          s += b.detail[v]!;
          n++;
        }
      }
      return s / n;
    };
    const heavy = createMannequin('male', PRESETS.m_heavy[1]);
    const athletic = createMannequin('male', PRESETS.m_athletic[1]);
    expect(mean(heavy)).toBeLessThan(0.6);
    expect(mean(athletic)).toBeGreaterThan(1);
    // Fuera del relieve (brazos, cabeza, manos): la grasa que dan las medidas también lo suaviza, salvo en la cara, las
    // manos y los pies. Antes el hombre pesado conservaba las venas y las estrías del músculo en los brazos.
    const T = heavy.template;
    const arm = T.regionOf.forearm_l;
    const head = T.regionOf.head;
    for (let v = 0; v < T.uniqueCount; v += 7) {
      if (T.region[v] === arm && T.DW[v]! > 0.95) {
        expect(heavy.detail[v]).toBeLessThan(0.5);
        expect(athletic.detail[v]).toBeGreaterThan(0.6);
      }
      if (T.region[v] === head && T.DW[v] === 0) expect(heavy.detail[v]).toBeCloseTo(athletic.detail[v]!, 1);
    }
  });

  // Las tangentes van con el mapa de normales: unitarias, apoyadas sobre la normal de la malla deformada (también en el
  // brazo, que gira) y con el signo del horneado. Sin ellas three armaba el marco con derivadas de pantalla y la línea
  // media (islas de UV espejadas) quedaba con una raya de luz y sombra.
  it.each(SEXES)('%s: las tangentes son unitarias, perpendiculares a la normal y conservan su signo', (sex) => {
    const body = createMannequin(sex, sex === 'male' ? PRESETS.m_heavy[1] : PRESETS.f_heavy[1]);
    const { tangents: TG, normals: N, template: T } = body;
    expect(TG.length).toBe(T.vertexCount * 4);
    let worst = 0;
    for (let v = 0; v < T.vertexCount; v++) {
      const [x, y, z, w] = [TG[4 * v]!, TG[4 * v + 1]!, TG[4 * v + 2]!, TG[4 * v + 3]!];
      const dot = x * N[3 * v]! + y * N[3 * v + 1]! + z * N[3 * v + 2]!;
      worst = Math.max(worst, Math.abs(Math.hypot(x, y, z) - 1), Math.abs(dot));
      expect(w).toBe(T.tangent[4 * v + 3]);
    }
    expect(worst).toBeLessThan(1e-4);
  });
});

// Cadera, glúteos y piernas no se miden: salen de ANSUR II (modelos sin bíceps) con las medidas dibujadas y el peso de
// la figura. Antes el peso inflaba solo las piernas sin tope (muslo × 1,79 con 250 kg), el muslo se achicaba con más
// peso en la mujer y el cráneo, el antebrazo y la muñeca engordaban.
describe('peso: solo mueve lo que no se mide', () => {
  it.each(SEXES)(
    '%s: de 35 a 250 kg cadera, muslo y pantorrilla nunca bajan y lo medido y la cabeza no se mueven',
    (sex) => {
      const base = BODY_DEFAULTS[sex];
      const body = createMannequin(sex);
      const T = body.template;
      const P = body.positions;
      // El contorno de la cabeza, por encima de las cejas: un lazo de la plantilla seguido en la malla deformada.
      const P0 = new Float32Array(T.uniqueCount * 3);
      for (let v = 0; v < T.uniqueCount; v++) P0.set([T.SGN[v]! * T.X[v]!, T.Y[v]!, T.Z[v]!], 3 * v);
      const yHead = T.levels.headBottom + 0.72 * (T.yMax - T.levels.headBottom);
      const head = pickLoop(P0, sliceLoops(P0, T.tri, null, 0, yHead, 0, 0, 1, 0), 0, yHead, 0)!;
      const rings = () => ({
        hip: loopLength(P, T.rings.hip),
        thigh: loopLength(P, T.rings.thigh),
        calf: loopLength(P, T.rings.calf),
        head: loopLength(P, head),
      });
      const ref = rings();
      const refMeasured = body.measure();
      const broken: string[] = [];
      let prev = ref;
      let first = ref;
      for (let kg = 35; kg <= 250; kg++) {
        body.deform({ ...base, weight: kg });
        const r = rings();
        if (kg === 35) first = r;
        for (const k of ['hip', 'thigh', 'calf'] as const) {
          if (kg > 35 && r[k] < prev[k] - 1e-6) broken.push(`${k} baja en ${kg} kg`);
        }
        if (Math.abs(r.head - ref.head) > 0.002) broken.push(`cabeza ${(100 * r.head).toFixed(2)} cm en ${kg} kg`);
        const real = body.measure();
        for (const k of ['neck', 'chest', 'waist', 'arm', 'back'] as const) {
          if (Math.abs(real[k] / refMeasured[k] - 1) > 0.005) broken.push(`${k} ${real[k].toFixed(2)} en ${kg} kg`);
        }
        prev = r;
      }
      expect(broken).toEqual([]);
      // El muslo sigue a ANSUR (altura y peso: elasticidad 0,57 en los dos sexos) con el peso de la figura. La banda de
      // peso es la ancha que eligió el dueño (×0,75–1,32 / ×0,78–1,40 del que dan los contornos): con 250 kg el muslo
      // engorda hasta ×1,17 / ×1,21 (la primera versión llegaba a ×1,8). Los vecinos de la curva (entrepierna, rodilla)
      // lo suavizan un poco, nunca de más.
      const b = ANSUR[sex].unmeasured.thigh.simple.b.weight;
      for (const [kg, r, lo, hi] of [
        [35, first, 0.82, 1],
        [250, prev, 1, sex === 'male' ? 1.2 : 1.25],
      ] as const) {
        const model = Math.log(plausibleBody(sex, { ...base, weight: kg }).shapeWeight / base.weight) * b;
        const got = Math.log(r.thigh / ref.thigh);
        expect(got / model, `muslo × ${Math.exp(got).toFixed(3)} en ${kg} kg`).toBeGreaterThan(0.9);
        expect(got / model, `muslo × ${Math.exp(got).toFixed(3)} en ${kg} kg`).toBeLessThan(1.001);
        expect(Math.exp(got)).toBeGreaterThanOrEqual(lo);
        expect(Math.exp(got)).toBeLessThanOrEqual(hi);
      }
    },
    60_000,
  );

  // Un cuerpo real pesa de 0,95 a 1,07 kg por litro: el peso de la figura contra el volumen de la malla. La malla no es
  // exacta (la cabeza y las manos son de la plantilla, la panza y la cadera se dibujan con nudos), y con la banda de peso
  // ancha el peso de la figura puede quedar un 30 % lejos del que dan los contornos, así que se acepta de 0,8 a 1,3; en
  // staging daba de 0,46 a 2,3.
  it.each([...Object.entries(PRESETS).map(([n, [s, m]]) => [n, s, m] as const), ...TYPICAL, ...OWNER_CASES])(
    '%s: la figura tiene una densidad creíble',
    (_name, sex, measures) => {
      const body = createMannequin(sex, measures);
      const litres = signedVolume(body.positions, body.template.tri) * 1000;
      const density = plausibleBody(sex, measures).shapeWeight / litres;
      expect(density).toBeGreaterThan(0.8);
      expect(density).toBeLessThan(1.3);
    },
  );
});

describe('busto que dan las medidas (figura femenina)', () => {
  const F = BODY_DEFAULTS.female;
  const before = (m: BodyMeasures) => Math.min(0.8, Math.max(0, (m.chest / m.back - 0.93) / 0.1));

  it('crece con el pecho, sin saltos, y ni el peso ni la espalda ni el cuello lo mueven', () => {
    expect(bustFromMeasures(F)).toBe(before(F));
    let prev = 0;
    for (let chest = BODY_LIMITS.chest.min; chest <= BODY_LIMITS.chest.max; chest += 0.5) {
      const m = { ...F, chest };
      const bust = bustFromMeasures(m);
      expect(bust).toBeGreaterThanOrEqual(prev);
      expect(bust - prev).toBeLessThan(0.05);
      prev = bust;
      for (const other of [{ back: 80 }, { back: 165 }, { weight: 35 }, { weight: 250 }, { neck: 26 }, { neck: 56 }]) {
        expect(bustFromMeasures({ ...m, ...other })).toBe(bust);
      }
    }
  });

  it('una mujer pesada con el pecho grande no tiene el busto al máximo solo por el pecho', () => {
    // f-con-panza (cuerpo típico): con un tórax fijo daba 0,8 y el pliegue de la axila se cerraba.
    const bust = bustFromMeasures({ height: 160, weight: 78, neck: 35, chest: 104, arm: 31, waist: 100, back: 104 });
    expect(bust).toBeGreaterThan(0.3);
    expect(bust).toBeLessThan(0.75);
  });

  it('con el pecho fijo, la altura apenas lo mueve y sin saltos', () => {
    const m = { ...F, chest: 96 };
    let prev = bustFromMeasures({ ...m, height: 135 });
    for (let h = 135.5; h <= 215; h += 0.5) {
      const bust = bustFromMeasures({ ...m, height: h });
      expect(bust).toBeLessThanOrEqual(prev);
      expect(prev - bust).toBeLessThan(0.02);
      prev = bust;
    }
  });
});

describe('forma por zona (músculo y grasa)', () => {
  const shapeWith = (levels: Partial<Record<BodyZone, { muscle?: number; fat?: number }>>): BodyShape =>
    Object.fromEntries(
      BODY_ZONES.map((zone) => [zone, { muscle: levels[zone]?.muscle ?? 0, fat: levels[zone]?.fat ?? 0 }]),
    ) as BodyShapeZones;
  const everywhere = (muscle: number, fat: number) =>
    shapeWith(Object.fromEntries(BODY_ZONES.map((zone) => [zone, { muscle, fat }])));
  // Con las partes de "Más partes" (las que no se nombran, en 0).
  const withExtras = (shape: BodyShape, levels: Partial<Record<BodyExtra, number>>): BodyShape => ({
    ...shape,
    extras: { glutes: 0, hips: 0, calves: 0, bust: 0, ...levels },
  });
  const allExtras = (level: number) => Object.fromEntries(BODY_EXTRAS.map((part) => [part, level]));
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
    // "Más partes" en 0 (o el bloque que falta) es lo mismo que sin forma, también después de unas en ±2.
    body.deform(measures, withExtras(everywhere(1, -1), allExtras(2)));
    expect(body.positions).not.toEqual(plain.positions);
    body.deform(measures, withExtras(shapeWith({}), {}));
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
    // "Más partes": cada una en sus dos puntas, todas juntas, y con zonas al azar.
    for (const part of BODY_EXTRAS) for (const lv of [-2, 2]) shapes.push(withExtras(shapeWith({}), { [part]: lv }));
    for (const lv of [-2, 2]) shapes.push(withExtras(everywhere(lv, lv), allExtras(lv)));
    for (let i = 0; i < 6; i++) {
      const zones = shapeWith(Object.fromEntries(BODY_ZONES.map((z) => [z, { muscle: level(), fat: level() }])));
      shapes.push(withExtras(zones, Object.fromEntries(BODY_EXTRAS.map((part) => [part, level()]))));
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
        // El busto cambia a propósito el contorno de pecho de la figura (la mitad de su cambio; ver el test del busto
        // en mannequin-shape.test.ts): con busto distinto de 0 el pecho no se compara.
        const bust = sex === 'female' && (shape.extras?.bust ?? 0) !== 0;
        for (const key of Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]) {
          if (key === 'chest' && bust) continue;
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
    shape.extras = { glutes: 1, hips: -2, calves: 2, bust: -1 };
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
          allFinite(body.detail) &&
          Object.values(body.bounds).every(Number.isFinite) &&
          Object.values(body.measure()).every(Number.isFinite);
        if (!ok) broken.push(label);
      };
      for (let mask = 0; mask < 1 << KEYS.length; mask += 3) {
        const measures = Object.fromEntries(
          KEYS.map((key, bit) => [key, (mask >> bit) & 1 ? BODY_LIMITS[key].max : BODY_LIMITS[key].min]),
        ) as BodyMeasures;
        for (const [muscle, fat] of CORNERS) {
          body.deform(measures, withExtras(everywhere(muscle, fat), allExtras(muscle)));
          check(`${JSON.stringify(measures)} ${muscle}/${fat}`);
        }
      }
      // Un payload viejo o roto en tiempo de ejecución: se acota o cuenta como 0.
      const junk = {
        chest: { muscle: NaN, fat: 99 },
        abdomen: { muscle: '2', fat: -Infinity },
        extras: { glutes: Infinity, hips: '1', calves: -7, bust: null },
      } as unknown as BodyShape;
      body.deform(BODY_DEFAULTS[sex], junk);
      check('basura');
      const clamped = body.positions.slice();
      body.deform(
        BODY_DEFAULTS[sex],
        withExtras(shapeWith({ chest: { fat: 2 }, abdomen: { muscle: 2 } }), { hips: 1, calves: -2 }),
      );
      expect(body.positions).toEqual(clamped);
      // Un bloque que no es un objeto cuenta como todo en 0.
      body.deform(BODY_DEFAULTS[sex], { ...shapeWith({}), extras: 'mucho' } as unknown as BodyShape);
      check('partes basura');
      expect(broken).toEqual([]);
    },
    30_000,
  ); // ~3 s solo: con la carga del CI se pasaba del tope de 5 s

  // Regresión: un patrón cortado a una altura donde todavía no valía 0 dejaba un escalón y una raya alrededor de la
  // cadera. Sobre líneas verticales que pasan por la piel, la pendiente de los patrones no puede saltar: sin cortes no
  // pasa de 0,35 (el deltoides, corto para no tocar la altura donde se mide la espalda); con aquel corte daba 2,4.
  it.each(SEXES)('%s: los patrones de forma no tienen saltos', (sex) => {
    const T = getMannequinTemplate(sex);
    const { trunk, arm } = shapePatterns(T.shapeGeo, T.shape.fix);
    // "Más partes" en los primeros cuatro casilleros: son del tronco y las piernas.
    const parts = extraPatterns(T.shapeGeo);
    const a = new Float64Array(8);
    const b = new Float64Array(8);
    const step = 2e-4;
    let worst = 0;
    for (let v = 0; v < T.uniqueCount; v += 37) {
      for (const fn of T.WA[v]! > 0.5 ? [arm] : [trunk, parts]) {
        let y = T.Y[v]! - 0.05;
        a.fill(0);
        b.fill(0);
        fn(T.X[v]!, y, T.Z[v]!, a);
        for (let k = 0; k < 500; k++) {
          y += step;
          fn(T.X[v]!, y, T.Z[v]!, b);
          for (let i = 0; i < 8; i++) worst = Math.max(worst, Math.abs(b[i]! - a[i]!) / step);
          a.set(b);
        }
      }
    }
    // (El busto ya no es un patrón de acá: tiene su propio campo, alisado sobre la malla.)
    expect(worst).toBeLessThan(0.35);
  });

  it.each(SEXES)('%s: simular grasa suaviza la zona y conserva la medición original', (sex) => {
    const base = Object.freeze({ ...BODY_DEFAULTS[sex] });
    const body = createMannequin(sex, base);
    const initial = body.positions.slice();
    const detail = body.detail.slice();
    for (const zone of BODY_ZONES) {
      const shape = shapeWith({ [zone]: { fat: 2 } });
      const { draw } = simulateBody(sex, base, base.weight, BODY_SHAPE_NEUTRAL, shape);
      body.deform(draw, shape);
      const mask = mannequinZone(body.template, zone);
      let softer = 0;
      for (let v = 0; v < body.template.uniqueCount; v++) {
        if (mask[v]! > 0.5 && body.detail[v]! < detail[v]! - 0.1) softer++;
      }
      expect(softer, zone).toBeGreaterThan(20);
      expect(draw.weight).toBe(base.weight);
      expect(draw.height).toBe(base.height);
      if (zone === 'abdomen') expect(body.measure().waist).toBeGreaterThan(base.waist);
      if (zone === 'chest') expect(body.measure().chest).toBeGreaterThan(base.chest);
      if (zone === 'arms') expect(body.measure().arm).toBeGreaterThan(base.arm);
    }
    body.deform(base);
    expect(body.positions).toEqual(initial);
  });

  // Las piernas no se miden: la forma cambia su volumen (hasta un 13 % del contorno en ±2).
  it.each(SEXES)('%s: piernas con más músculo o más grasa crecen, con menos se afinan', (sex) => {
    const measures = BODY_DEFAULTS[sex];
    const body = createMannequin(sex, measures);
    const legCm = (b: Mannequin, f: number) => {
      const y = f * (b.bounds.yMax - b.bounds.yMin);
      const lp = pickLoop(b.positions, sliceLoops(b.positions, b.template.tri, null, 0, y, 0, 0, 1, 0), 0.09, y, 0);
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
    for (const key of [...KEYS, ...BODY_ZONES, ...BODY_EXTRAS]) {
      const zone = mannequinZone(T, key);
      expect(zone.length).toBe(T.vertexCount);
      expect(zone.every((w) => w >= 0 && w <= 1)).toBe(true);
      // Altura y peso son de todo el cuerpo: no pintan ninguna zona. La figura masculina no tiene busto.
      if (key === 'height' || key === 'weight' || (key === 'bust' && sex === 'male'))
        expect(zone.every((w) => w === 0)).toBe(true);
      else expect(zone.some((w) => w > 0.3)).toBe(true);
      expect(mannequinZone(T, key)).toBe(zone);
      // Los duplicados de las costuras pintan igual que su vértice.
      for (let k = 0; k < T.dup.length; k += 53) expect(zone[T.uniqueCount + k]).toBe(zone[T.dup[k]!]);
    }
    const L = T.levels;
    // El cuello no pinta por debajo de los hombros ni la panza por fuera del abdomen.
    const neck = mannequinZone(T, 'neck');
    const waist = mannequinZone(T, 'waist');
    const legs = mannequinZone(T, 'legs');
    const arms = mannequinZone(T, 'arms');
    const [glutes, hips, calves, bust] = BODY_EXTRAS.map((part) => mannequinZone(T, part));
    let stray = 0;
    for (let v = 0; v < T.uniqueCount; v++) {
      const y = T.Y[v]!;
      if (y < L.shoulder && neck[v] !== 0) stray++;
      if ((y > L.chest || y < L.crotch) && waist[v] !== 0) stray++;
      // Las piernas (con los glúteos) no pintan el tronco de la panza para arriba, ni los brazos el cuerpo.
      if (y > L.waist && legs[v] !== 0) stray++;
      if (T.WA[v] === 0 && arms[v] !== 0) stray++;
      // Cada parte, en su lugar: glúteos y cadera entre la rodilla y la panza, pantorrillas debajo de la rodilla y el
      // busto entre la panza y los hombros. Ninguna pinta el brazo.
      if ((y > L.waist || y < L.knee) && (glutes![v] !== 0 || hips![v] !== 0)) stray++;
      if (y > L.knee && calves![v] !== 0) stray++;
      if ((y < L.waist || y > L.shoulder) && bust![v] !== 0) stray++;
      if (T.WA[v]! > 0.5 && (glutes![v]! > 0.1 || hips![v]! > 0.1 || bust![v]! > 0.1)) stray++;
    }
    expect(stray).toBe(0);
  });
});
