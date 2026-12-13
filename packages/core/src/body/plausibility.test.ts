import { describe, expect, it } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_LIMITS,
  BODY_SHAPE_NEUTRAL,
  BODY_STORED_LIMITS,
  type BodyMeasures,
  type BodySex,
} from '../schemas/body';
import { BACK_FIGURE_BAND, bodyNoticeText, plausibleBody, simulateBody, type BodyNotice } from './plausibility';

type Key = keyof BodyMeasures;
const KEYS = Object.keys(BODY_LIMITS) as Key[];
const SEXES = ['male', 'female'] as const;
const M = BODY_DEFAULTS.male;
const F = BODY_DEFAULTS.female;
// Base del dueño (capturas del 15/11/2026; la espalda es la de BODY_DEFAULTS).
const OWNER: BodyMeasures = { height: 180, weight: 65.7, neck: 41, chest: 100, arm: 33, waist: 88, back: 118 };

describe('simulación de peso', () => {
  it.each([
    ['male', { ...M, weight: 164 }],
    ['female', { ...F, weight: 155 }],
    ['male', { ...OWNER, weight: 35 }],
    ['female', { ...F, weight: 35 }],
  ] as const)('%s: abrir y reiniciar conserva la figura aunque el peso no cierre', (sex, input) => {
    const base = plausibleBody(sex, input).draw;
    expect(base.weight).not.toBe(input.weight);
    const project = (kg: number) => simulateBody(sex, input, kg, BODY_SHAPE_NEUTRAL, BODY_SHAPE_NEUTRAL).draw;
    expect(project(input.weight)).toEqual(base);
    expect(project(Number.NaN)).toEqual(base);
    const step = project(input.weight + 0.1);
    expect(step.waist).toBeGreaterThan(base.waist);
    for (const key of KEYS) expect(Math.abs(step[key] - base[key])).toBeLessThan(0.5);
    expect(project(input.weight)).toEqual(base);
  });

  it.each([
    ['male', M, 164],
    ['female', F, 155],
    ['male', OWNER, 164],
  ] as const)(
    '%s: cambia los contornos a ritmos distintos y llega a los extremos sin perder la base',
    (sex, base, high) => {
      const project = (kg: number) => simulateBody(sex, base, kg, BODY_SHAPE_NEUTRAL, BODY_SHAPE_NEUTRAL);
      expect(project(base.weight).draw).toEqual(base);
      const up = project(base.weight + 10).draw;
      expect(up.waist / base.waist).toBeGreaterThan(up.chest / base.chest);
      expect(up.chest / base.chest).toBeGreaterThan(up.back / base.back);
      expect(project(250).draw.waist).toBeGreaterThan(project(high).draw.waist);
      expect(project(250).notices.some((n) => n.key === 'weight')).toBe(true);
      expect(project(Number.NaN).draw).toEqual(base);
      let last = 0;
      for (let kg = 35; kg <= 250; kg++) {
        const { draw } = project(kg);
        expect(draw.height).toBe(base.height);
        expect(draw.waist).toBeGreaterThanOrEqual(last);
        expect(plausibleBody(sex, draw).draw).toEqual(draw);
        last = draw.waist;
      }
    },
  );
});

// Cuerpos reales del centro: ninguno puede ver un aviso. Los de las colas conjuntas pueden ver 'figure' (AT_FIGURE_LIMIT).
const REAL: [string, BodySex, BodyMeasures][] = [
  // Los 7 presets de mannequin.test.ts.
  ['m_base', 'male', M],
  ['f_base', 'female', F],
  ['m_heavy', 'male', { height: 172, weight: 108, neck: 43, chest: 116, arm: 37, waist: 122, back: 128 }],
  ['m_athletic', 'male', { height: 182, weight: 88, neck: 41, chest: 114, arm: 42, waist: 80, back: 134 }],
  ['m_slim', 'male', { height: 180, weight: 62, neck: 35, chest: 88, arm: 27, waist: 72, back: 104 }],
  ['f_heavy', 'female', { height: 158, weight: 88, neck: 36, chest: 112, arm: 34, waist: 106, back: 112 }],
  ['f_athletic', 'female', { height: 170, weight: 63, neck: 32, chest: 92, arm: 29, waist: 66, back: 104 }],
  // Las 8 típicas de la auditoría.
  ['m-alto-flaco', 'male', { height: 195, weight: 72, neck: 36, chest: 92, arm: 28, waist: 76, back: 110 }],
  ['m-bajo-pesado', 'male', { height: 160, weight: 95, neck: 42, chest: 112, arm: 35, waist: 112, back: 120 }],
  ['m-musculoso', 'male', { height: 178, weight: 90, neck: 42, chest: 115, arm: 40, waist: 82, back: 132 }],
  ['m-con-panza', 'male', { height: 172, weight: 92, neck: 41, chest: 108, arm: 33, waist: 110, back: 120 }],
  ['f-alta-flaca', 'female', { height: 180, weight: 58, neck: 30, chest: 84, arm: 24, waist: 64, back: 96 }],
  ['f-baja-pesada', 'female', { height: 150, weight: 85, neck: 37, chest: 110, arm: 35, waist: 102, back: 108 }],
  ['f-musculosa', 'female', { height: 168, weight: 66, neck: 33, chest: 94, arm: 31, waist: 68, back: 106 }],
  ['f-con-panza', 'female', { height: 160, weight: 78, neck: 35, chest: 104, arm: 31, waist: 100, back: 104 }],
  // ANSUR II con cada medida en su percentil 5, 50 y 95 (brazo relajado = bíceps flexionado − 2,5 o − 1,0 cm).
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
  // La base del dueño: con la banda de peso ancha (decisión del dueño, 15/11/2026) su peso cierra con sus contornos (0,80).
  ['dueño', 'male', OWNER],
  // Mucho pecho con la espalda que ANSUR espera para ese pecho (hombros/pecho 1,03): antes la figura no llegaba.
  [
    'h pecho 125, espalda ANSUR',
    'male',
    { height: 175.5, weight: 109.6, neck: 44, chest: 125, arm: 39, waist: 111, back: 128.5 },
  ],
];

// key:kind de cada aviso, en orden, y lo que dibuja la figura (± 0,05). Los números salen de esta fórmula (ANSUR II).
const CONTRADICTORY: [string, BodySex, BodyMeasures, string[], Partial<BodyMeasures>][] = [
  // Del dueño: todos son datos guardados con los rangos de antes, fuera del rango nuevo.
  ['dueño cuello 70', 'male', { ...OWNER, neck: 70 }, ['neck:range'], { neck: 43.665 }],
  ['dueño espalda 75,5', 'male', { ...OWNER, back: 75.5 }, ['back:range'], { back: 104.764 }],
  ['dueño espalda 200', 'male', { ...OWNER, back: 200 }, ['back:range'], { back: 126.715 }],
  ['dueño peso 300', 'male', { ...OWNER, weight: 300 }, ['weight:range'], { weight: 108.672 }],
  ['dueño peso 30', 'male', { ...OWNER, weight: 30 }, ['weight:range'], { weight: 61.746 }],
  [
    'dueño altura 230',
    'male',
    { ...OWNER, height: 230 },
    ['height:range', 'weight:check', 'height:proportions'],
    { height: 215, weight: 73.262 },
  ],
  // Captura 2: con la altura en 135 la espalda deja de cerrar, y el aviso lo dice (related = pecho y altura).
  [
    'dueño altura 120',
    'male',
    { ...OWNER, height: 120 },
    ['height:range', 'back:check', 'height:proportions'],
    { height: 135, back: 117.42 },
  ],
  // Los mismos casos en los bordes del rango nuevo: se pueden cargar, así que avisan "Revisá" y no 'range'.
  ['dueño cuello 56', 'male', { ...OWNER, neck: 56 }, ['neck:check'], { neck: 43.665 }],
  ['dueño espalda 80', 'male', { ...OWNER, back: 80 }, ['back:check'], { back: 104.764 }],
  ['dueño espalda 165', 'male', { ...OWNER, back: 165 }, ['back:check'], { back: 126.715 }],
  ['dueño peso 35', 'male', { ...OWNER, weight: 35 }, ['weight:check'], { weight: 61.746 }],
  ['dueño peso 250', 'male', { ...OWNER, weight: 250 }, ['weight:check'], { weight: 108.672 }],
  ['dueño altura 135', 'male', { ...OWNER, height: 135 }, ['back:check', 'height:proportions'], { back: 117.42 }],
  ['dueño altura 215', 'male', { ...OWNER, height: 215 }, ['weight:check', 'height:proportions'], { weight: 73.262 }],
  // Contradictorias de la auditoría.
  ['h espalda menor que el pecho', 'male', { ...M, chest: 110, back: 90 }, ['back:check'], { back: 110 }],
  ['m espalda menor que el pecho', 'female', { ...F, chest: 100, back: 80 }, ['back:check'], { back: 94 }],
  [
    'h cuello enorme, cuerpo chico',
    'male',
    { height: 160, weight: 55, neck: 60, chest: 85, arm: 25, waist: 70, back: 100 },
    ['neck:range'],
    { neck: 40.057 },
  ],
  [
    'm cuello enorme, cuerpo chico',
    'female',
    { height: 150, weight: 45, neck: 55, chest: 78, arm: 22, waist: 60, back: 88 },
    ['neck:check'],
    { neck: 34.068 },
  ],
  ['h peso alto, medidas chicas', 'male', { ...M, weight: 200 }, ['weight:check'], { weight: 103.672 }],
  ['m peso alto, medidas chicas', 'female', { ...F, weight: 150 }, ['weight:check'], { weight: 81.43 }],
  [
    'h peso bajo, medidas grandes',
    'male',
    { ...M, weight: 45, chest: 120, waist: 110 },
    ['back:figure', 'weight:check'],
    { back: 120, weight: 73.678 },
  ],
  [
    'h pecho chico para su altura',
    'male',
    { ...M, height: 210, chest: 80 },
    ['chest:check', 'height:proportions'],
    { chest: 88.2 },
  ],
  ['h brazo grueso para su pecho', 'male', { ...M, arm: 50 }, ['arm:check'], { arm: 39.849 }],
  ['h panza chica para su pecho', 'male', { ...M, waist: 55 }, ['waist:check'], { waist: 58 }],
];

// Cuerpos posibles que la plantilla no dibuja tal cual: nunca "Revisá", solo 'figure'. Que estas personas vean el aviso
// de límite de la figura es una decisión pendiente del dueño. Con la cintura escapular nueva, de la espalda lo ve menos de
// 1 de cada 100 personas de ANSUR II (antes, 1 de cada 10 hombres).
const AT_FIGURE_LIMIT: [string, BodySex, BodyMeasures, string[], Partial<BodyMeasures>][] = [
  // Cola conjunta de ANSUR: mucho pecho con la espalda que ANSUR espera para ese pecho (hombros/pecho < 0,94 en mujeres).
  [
    'm pecho 112, espalda 104',
    'female',
    { height: 162.6, weight: 80.9, neck: 36, chest: 112, arm: 35, waist: 101.5, back: 104 },
    ['back:figure'],
    { back: 105.28 },
  ],
  // Obesidad mórbida con contornos que cierran: el IMC de más de 50 es el tope de la figura, no un error.
  [
    'h 175 cm, 160 kg',
    'male',
    { height: 175, weight: 160, neck: 50, chest: 145, arm: 44, waist: 150, back: 145 },
    ['weight:figure'],
    { back: 145, weight: 153.125 },
  ],
  [
    'm 162 cm, 150 kg',
    'female',
    { height: 162, weight: 150, neck: 42, chest: 145, arm: 46, waist: 140, back: 125 },
    ['back:figure', 'weight:figure'],
    { back: 136.3, weight: 131.22 },
  ],
  [
    'm 155 cm, 130 kg, panza 145',
    'female',
    { height: 155, weight: 130, neck: 42, chest: 140, arm: 45, waist: 145, back: 122 },
    ['back:figure', 'weight:figure'],
    { back: 131.6, weight: 120.125 },
  ],
];

const kinds = (notices: BodyNotice[]) => notices.map((n) => `${n.key}:${n.kind}`);

// Semilla fija: los mismos cuerpos en cada corrida.
function rng(seed: number) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
}
const randomBody = (random: () => number): BodyMeasures =>
  Object.fromEntries(
    KEYS.map((k) => {
      const { min, max } = BODY_STORED_LIMITS[k];
      return [k, Math.round((min + (max - min) * random()) * 10) / 10];
    }),
  ) as BodyMeasures;
const corners = (limits: Record<Key, { min: number; max: number }>) =>
  Array.from(
    { length: 1 << KEYS.length },
    (_, mask) =>
      Object.fromEntries(KEYS.map((k, bit) => [k, (mask >> bit) & 1 ? limits[k].max : limits[k].min])) as BodyMeasures,
  );

describe('plausibleBody', () => {
  it.each(REAL)('%s: un cuerpo real no tiene avisos y se dibuja tal cual', (_name, sex, m) => {
    const p = plausibleBody(sex, m);
    expect(p.notices).toEqual([]);
    expect(p.draw).toEqual(m);
    expect(p.shapeWeight).toBe(m.weight);
  });

  it.each([...CONTRADICTORY, ...AT_FIGURE_LIMIT])(
    '%s: avisa y dibuja el valor posible más cercano',
    (_name, sex, m, expected, draw) => {
      const p = plausibleBody(sex, m);
      expect(kinds(p.notices)).toEqual(expected);
      for (const [key, value] of Object.entries(draw) as [Key, number][]) expect(p.draw[key]).toBeCloseTo(value, 1);
      expect(p.shapeWeight).toBe(p.draw.weight);
      for (const n of p.notices) expect(n.value).toBe(p.draw[n.key]);
    },
  );

  it.each(AT_FIGURE_LIMIT)('%s: un cuerpo posible nunca recibe "Revisá"', (_name, sex, m) => {
    expect(plausibleBody(sex, m).notices.every((n) => n.kind === 'figure')).toBe(true);
  });

  it('el aviso dice contra qué medidas se comparó', () => {
    const [back] = plausibleBody('male', { ...M, chest: 110, back: 90 }).notices;
    expect(back?.related).toEqual(['chest', 'height']);
    const [weight] = plausibleBody('male', { ...M, weight: 200 }).notices;
    expect(weight?.related).toEqual(['height', 'chest', 'waist', 'neck', 'back']);
    const [range] = plausibleBody('male', { ...M, neck: 70 }).notices;
    expect(range?.related).toEqual([]);
  });

  it('lo que no es un número cae al valor por defecto, con aviso, y nunca da NaN', () => {
    const junk = { height: NaN, weight: Infinity, neck: -5, chest: 1e9, arm: 0, waist: NaN, back: 100 };
    const p = plausibleBody('female', junk);
    expect(p.draw.height).toBe(F.height);
    // La panza cae a 72 y después sube a lo mínimo para el pecho, que quedó en el tope de 162 (1,00 × altura).
    expect(p.draw.chest).toBe(F.height);
    expect(p.draw.waist).toBeCloseTo(0.58 * F.height, 9);
    expect(Object.values(p.draw).every(Number.isFinite)).toBe(true);
    expect(kinds(p.notices).filter((k) => k.endsWith(':range'))).toEqual(
      ['height', 'weight', 'neck', 'chest', 'arm', 'waist'].map((k) => `${k}:range`),
    );
  });

  // Las esquinas de los dos rangos y 500 cuerpos al azar dentro de lo que se puede leer de una medición guardada.
  const random = rng(20261115);
  const CASES = SEXES.flatMap((sex) =>
    [
      ...corners(BODY_LIMITS),
      ...corners(BODY_STORED_LIMITS),
      ...Array.from({ length: 500 }, () => randomBody(random)),
    ].map((m) => [sex, m] as const),
  );

  it('es idempotente, queda en banda y avisa si y solo si la medida cambió', () => {
    const broken: string[] = [];
    for (const [sex, m] of CASES) {
      const p = plausibleBody(sex, m);
      const again = plausibleBody(sex, p.draw);
      const fail = (why: string) => broken.push(`${sex} ${JSON.stringify(m)}: ${why}`);
      if (!Object.values(p.draw).every(Number.isFinite)) fail('NaN');
      if (JSON.stringify(again.draw) !== JSON.stringify(p.draw)) fail('no es idempotente');
      if (again.shapeWeight !== p.shapeWeight) fail('shapeWeight cambia');
      if (again.notices.some((n) => n.kind !== 'proportions')) fail(`avisa sobre lo dibujado: ${kinds(again.notices)}`);
      for (const key of KEYS) {
        const flagged = p.notices.some((n) => n.key === key && n.kind !== 'proportions');
        if (flagged !== (p.draw[key] !== m[key])) fail(`aviso de ${key} sin cambio o cambio sin aviso`);
        const { min, max } = BODY_LIMITS[key];
        if (p.draw[key] < min - 1e-9 || p.draw[key] > max + 1e-9) fail(`${key} fuera de BODY_LIMITS`);
      }
      const { height: H, chest: C, back: B, weight: W } = p.draw;
      if (C < 0.42 * H - 1e-9 || C > H + 1e-9) fail('pecho/altura');
      // La espalda queda en lo que la figura dibuja, salvo que eso caiga fuera de BODY_LIMITS (pecho de más de 157 cm).
      const [f0, f1] = BACK_FIGURE_BAND[sex];
      const atLimit = B === BODY_LIMITS.back.min || B === BODY_LIMITS.back.max;
      if (!atLimit && (B < f0 * C - 1e-9 || B > f1 * C + 1e-9)) fail('espalda/pecho');
      const bmi = W / (H / 100) ** 2;
      const wAtLimit = W === BODY_LIMITS.weight.min || W === BODY_LIMITS.weight.max;
      if (!wAtLimit && (bmi < 15 - 1e-9 || bmi > 50 + 1e-9)) fail('IMC efectivo');
    }
    expect(broken).toEqual([]);
  });

  it('es continuo: 0,5 en una medida mueve lo dibujado 0,75 como mucho y el peso de la figura 2 kg', () => {
    const random2 = rng(4242);
    let worst = 0;
    let worstWeight = 0;
    for (let i = 0; i < 1000; i++) {
      const sex = SEXES[i % 2]!;
      const m = randomBody(random2);
      const key = KEYS[Math.floor(random2() * KEYS.length)]!;
      const a = plausibleBody(sex, m);
      const b = plausibleBody(sex, { ...m, [key]: m[key] + 0.5 });
      for (const k of KEYS) if (k !== 'weight') worst = Math.max(worst, Math.abs(a.draw[k] - b.draw[k]));
      worstWeight = Math.max(worstWeight, Math.abs(a.shapeWeight - b.shapeWeight));
    }
    expect(worst).toBeLessThanOrEqual(0.75);
    expect(worstWeight).toBeLessThanOrEqual(2);
  });

  it('es determinista y no toca lo que recibe', () => {
    const m = { ...OWNER, neck: 70 };
    const copy = { ...m };
    expect(plausibleBody('male', m)).toEqual(plausibleBody('male', m));
    expect(m).toEqual(copy);
    expect(plausibleBody('male', m).draw).not.toBe(plausibleBody('male', m).draw);
  });
});

describe('bodyNoticeText', () => {
  const text = (sex: BodySex, m: BodyMeasures) => plausibleBody(sex, m).notices.map(bodyNoticeText);

  it('dato viejo fuera de rango, con los números como se escriben acá', () => {
    expect(text('male', { ...OWNER, neck: 70 })).toEqual([
      'Este valor está fuera de lo que se puede cargar (26 a 56 cm). Revisalo antes de guardar: la figura usa 43,7 cm.',
    ]);
    expect(text('male', { ...OWNER, weight: 300 })).toEqual([
      'Este valor está fuera de lo que se puede cargar (35 a 250 kg). Revisalo antes de guardar: la figura usa 108,7 kg.',
    ]);
  });

  it('"Revisá" para una combinación poco probable y "límite de la figura" para una posible', () => {
    expect(text('female', { height: 150, weight: 45, neck: 55, chest: 78, arm: 22, waist: 60, back: 88 })).toEqual([
      'El cuello no cierra con tu pecho, tu panza y tu altura. Revisá la medida: va a mitad del cuello, sin apretar. La figura usa 34,1 cm.',
    ]);
    expect(text('male', { ...M, weight: 45, chest: 120, waist: 110 })).toEqual([
      'La espalda es posible, pero la figura no llega a mostrarla así: usa 120 cm. Tus números no cambian.',
      'El peso no cierra con tu altura, tu pecho, tu panza, tu cuello y tu espalda. Revisá esas medidas. Para la cadera y las piernas, la figura usa 73,7 kg.',
    ]);
    expect(
      text('male', { ...M, weight: 160, height: 175, neck: 50, chest: 145, arm: 44, waist: 150, back: 145 }),
    ).toEqual(['El peso es posible, pero la figura no llega a mostrarlo así: usa 153,1 kg. Tus números no cambian.']);
  });

  it('el "Revisá" nombra todas las medidas contra las que se comparó', () => {
    expect(text('male', { ...OWNER, height: 135 })[0]).toBe(
      'La espalda no cierra con tu pecho y tu altura. Revisá esas medidas: la espalda rodea el cuerpo entero por los hombros, con los brazos al costado. La figura usa 117,4 cm.',
    );
    expect(text('male', { ...M, height: 210, chest: 80 })[0]).toBe(
      'El pecho no cierra con tu altura. Revisá la medida: a la altura de las tetillas, después de soltar el aire. La figura usa 88,2 cm.',
    );
    expect(text('male', { ...M, arm: 50 })).toEqual([
      'El brazo no cierra con tu pecho. Revisá la medida: brazo relajado, a mitad del bíceps. La figura usa 39,8 cm.',
    ]);
    expect(text('male', { ...M, waist: 55 })[0]).toEqual(
      'La panza no cierra con tu altura y tu pecho. Revisá la medida: a la altura del ombligo, sin meter la panza. La figura usa 58 cm.',
    );
  });

  it('altura fuera de 145 a 205 cm: las proporciones son aproximadas', () => {
    expect(text('female', { ...F, height: 140 })).toEqual([
      'Con menos de 145 cm o más de 205 cm, las proporciones de la figura son aproximadas.',
    ]);
  });
});
