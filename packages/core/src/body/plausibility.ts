import {
  BODY_DEFAULTS,
  BODY_LABELS,
  BODY_LIMITS,
  BODY_WITH_ARTICLE,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
} from '../schemas/body';
import { ANSUR, ansurPredict } from './anthro';

// Medidas que no pueden ir juntas (decisión del dueño del 15/11/2026): se guardan igual y nunca se bloquea. La figura
// dibuja el valor posible más cercano y cada medida que cambió lleva su aviso. Son datos de salud: corre en el navegador
// o en el servidor del socio, y no se loguea nada.

type Key = keyof BodyMeasures;
type Band = readonly [number, number];

export type BodyNoticeKind = 'range' | 'check' | 'figure' | 'proportions';
/** `value` es lo que usa la figura; `related`, las medidas contra las que se comparó. */
export type BodyNotice = { key: Key; kind: BodyNoticeKind; related: Key[]; value: number };

/**
 * Espalda/pecho que la plantilla dibuja (medido con la cintura escapular nueva): con esto ve el aviso 'figure' el 0,9 %
 * de los hombres de ANSUR II y el 0,9 % de las mujeres (antes, 10 % y 3,7 %). En la punta de abajo, con mucho pecho, los
 * hombros quedan caídos (trapecio de hasta 51°).
 */
export const BACK_FIGURE_BAND: Record<BodySex, Band> = { male: [1, 1.4], female: [0.94, 1.32] };

// Peso / peso esperable por las medidas. Más ancha que ANSUR a ±3,5 desvíos (×0,874–1,144 / ×0,822–1,217) por decisión
// del dueño (15/11/2026): menos avisos, y quien tiene grasa en las piernas las ve más gruesas (muslo hasta ×1,17 / ×1,21
// en el tope, contra ×1,8 de la primera versión). La base del dueño (180 cm, 65,7 kg, pecho 100, panza 88) da 0,80.
const WEIGHT_BAND: Record<BodySex, Band> = { male: [0.75, 1.32], female: [0.78, 1.4] };
// Pecho y panza: bandas del plan. ANSUR no tiene un modelo de pecho con solo la altura (en sus datos, pecho/altura va de
// 0,44 a 0,80), y la panza a ±3,5 desvíos (0,72 a 1,08 del pecho) marca a los atletas y queda corta en obesidad. El techo
// de panza/altura es 1,1 y no 0,9: ANSUR extrapolado a IMC 60 da panzas de 1,12 × la altura (LEEME §5), y 1,1 deja
// cargar la panza máxima (175) desde 160 cm.
const CHEST_PER_HEIGHT: Band = [0.42, 1.0];
const WAIST_PER_HEIGHT: Band = [0.32, 1.1];
const WAIST_PER_CHEST: Band = [0.58, 1.35];

const KEYS = Object.keys(BODY_LIMITS) as Key[];
const { clampSd, bmiEff, statureEvalCm } = ANSUR.guards;
// Los percentiles 0,5 y 99,5 están a 2,576 desvíos de la mediana: en log se estiran hasta clampSd.
const stretch = (p50: number, p: number) => p50 * (p / p50) ** (clampSd / 2.5758);
const around = (pred: number, sd: number): Band => [pred * Math.exp(-clampSd * sd), pred * Math.exp(clampSd * sd)];
const clamp = (v: number, [lo, hi]: Band) => Math.min(hi, Math.max(lo, v));
const limits = (key: Key): Band => [BODY_LIMITS[key].min, BODY_LIMITS[key].max];

/** El peso que ANSUR II espera para esa altura y esos contornos (sin el bíceps): no usa el peso cargado. */
export function contourWeight(sex: BodySex, m: BodyMeasures): number {
  return ansurPredict(ANSUR[sex].weight.no_biceps5, {
    stature: m.height,
    chest: m.chest,
    waist: m.waist,
    neck: m.neck,
    shoulder: m.back,
  });
}

/**
 * Lo que dibuja la figura para estas medidas, y por qué. Orden fijo: cada paso acota solo su medida contra las que ya
 * quedaron fijas, así que el resultado es idempotente y continuo. Hay aviso si y solo si esa medida cambió (salvo
 * 'proportions', que avisa de la altura sin tocarla). `shapeWeight` (= draw.weight) es el peso con el que se dibuja lo
 * que no se mide.
 */
export function plausibleBody(
  sex: BodySex,
  m: BodyMeasures,
): { draw: BodyMeasures; shapeWeight: number; notices: BodyNotice[] } {
  const A = ANSUR[sex];
  const d = { ...BODY_DEFAULTS[sex] };
  const byKey = new Map<Key, BodyNotice>();
  // Un dato viejo fuera de rango sigue avisando eso aunque después se acote otra vez contra las demás medidas.
  const flag = (key: Key, kind: BodyNoticeKind, related: Key[]) => {
    if (!byKey.has(key)) byKey.set(key, { key, kind, related, value: 0 });
  };
  // 'check' si sale de lo plausible; 'figure' si es plausible pero la plantilla no la dibuja bien. Siempre termina
  // dentro de BODY_LIMITS, así una segunda pasada no cambia nada.
  const fit = (key: Key, related: Key[], plausible: Band[], figure: Band[] = []) => {
    const before = d[key];
    const inBand = plausible.reduce(clamp, before);
    const after = [...figure, limits(key)].reduce(clamp, inBand);
    if (after !== before) flag(key, inBand !== before ? 'check' : 'figure', related);
    d[key] = after;
  };

  // a) Lo que no es número cae al valor por defecto, y todo se acota al rango de los controles.
  for (const key of KEYS) {
    const v = Number(m[key]);
    if (Number.isFinite(v)) d[key] = clamp(v, limits(key));
    if (d[key] !== m[key]) flag(key, 'range', []);
  }
  // b) La altura no se acota: fuera del tramo de los datos solo se avisa.
  const H = d.height;
  const h2 = (H / 100) ** 2;
  const proportions: BodyNotice[] =
    H < statureEvalCm[0] || H > statureEvalCm[1] ? [{ key: 'height', kind: 'proportions', related: [], value: H }] : [];
  // c) Pecho y d) panza contra la altura y el pecho.
  fit('chest', ['height'], [[CHEST_PER_HEIGHT[0] * H, CHEST_PER_HEIGHT[1] * H]]);
  const C = d.chest;
  fit(
    'waist',
    ['height', 'chest'],
    [
      [
        Math.max(WAIST_PER_HEIGHT[0] * H, WAIST_PER_CHEST[0] * C),
        Math.min(WAIST_PER_HEIGHT[1] * H, WAIST_PER_CHEST[1] * C),
      ],
    ],
  );
  // e) Espalda: la esperable para ese pecho y esa altura, y lo que la plantilla dibuja.
  const shoulder = A.conditional['shoulder~chest+stature'];
  const [f0, f1] = BACK_FIGURE_BAND[sex];
  fit(
    'back',
    ['chest', 'height'],
    [around(ansurPredict(shoulder, { chest: C, stature: H }), shoulder.sd)],
    [[f0 * C, f1 * C]],
  );
  // f) Brazo / pecho.
  const arm = A.ratioPcts['arm_relaxed_est/chest'];
  fit('arm', ['chest'], [[stretch(arm['50'], arm['0.5']) * C, stretch(arm['50'], arm['99.5']) * C]]);
  // g) Cuello según pecho e IMC. El IMC sale de altura, pecho y panza, no del peso cargado: un peso imposible no puede
  // hacer que el cuello parezca el error. El desvío suma lo que erra esa estimación del IMC.
  const cw = A.weight.h_chest_waist3;
  const neck = A.conditional['neck~chest+bmi'];
  const bmi = clamp(ansurPredict(cw, { stature: H, chest: C, waist: d.waist }) / h2, bmiEff);
  fit(
    'neck',
    ['chest', 'waist', 'height'],
    [around(ansurPredict(neck, { chest: C, bmi }), Math.hypot(neck.sd, neck.b.bmi * cw.sd))],
  );
  // h) Peso: el esperable por los contornos ya fijos, con la banda de arriba. El IMC de 15 a 50 es el tope de la figura
  // (LEEME, "Dominio y guardas"), no de lo posible: un IMC de 52 con contornos que cierran avisa 'figure', no "Revisá".
  const wpred = contourWeight(sex, d);
  const [c0, c1] = WEIGHT_BAND[sex];
  fit(
    'weight',
    ['height', 'chest', 'waist', 'neck', 'back'],
    [[c0 * wpred, c1 * wpred]],
    [[bmiEff[0] * h2, bmiEff[1] * h2]],
  );

  const notices = [...byKey.values(), ...proportions];
  for (const n of notices) n.value = d[n.key];
  return { draw: d, shapeWeight: d.weight, notices };
}

/** Solo para explorar la silueta. Siempre parte del mismo cuerpo, nunca de la proyección anterior. */
export function simulateBody(
  sex: BodySex,
  measures: BodyMeasures,
  weight: number,
  initial: BodyShape,
  shape: BodyShape,
) {
  const base = plausibleBody(sex, measures).draw;
  const entered = Number.isFinite(measures.weight) ? clamp(measures.weight, limits('weight')) : base.weight;
  const target = Number.isFinite(weight) ? clamp(weight, limits('weight')) : entered;
  // Si los contornos limitan el peso dibujado, al abrir y al reiniciar la figura debe seguir siendo la original.
  const relative = base.weight * (target / entered);
  // Fuera del percentil 99,5 del IMC de la muestra, amortiguamos la extrapolación hacia el tope del modelo.
  // Escalar sin freno hasta 250 kg levantaba los hombros en punta y estiraba el pecho hacia delante.
  const h2 = (base.height / 100) ** 2;
  const start = Math.max(base.weight, (sex === 'male' ? 39.64 : 36.05) * h2);
  const room = ANSUR.guards.bmiEff[1] * h2 - start;
  const excess = relative - start;
  const projected = excess > 0 ? start + (excess * room) / (excess + room) : relative;
  // Al dividir las curvas a la misma altura se cancelan el intercepto y la estatura.
  const ratio = projected / base.weight;
  const power = ANSUR[sex].weightPowers;
  const flex = sex === 'male' ? 2.5 : 1;
  // En la simulación también cambia el contorno. En la medición real la cinta siempre manda.
  // Son pasos visuales, no porcentajes de grasa. Las piernas ya ganan volumen con el patrón de la malla.
  const fullness = (zone: 'chest' | 'abdomen' | 'arms', step: number) =>
    1 + step * (shape[zone].fat - initial[zone].fat);
  return plausibleBody(sex, {
    height: base.height,
    weight: target,
    neck: base.neck * ratio ** power.neck,
    chest: base.chest * ratio ** power.chest * fullness('chest', 0.03),
    waist: base.waist * ratio ** power.waist * fullness('abdomen', 0.05),
    arm: ((base.arm + flex) * ratio ** power.arm - flex) * fullness('arms', 0.04),
    back: base.back * ratio ** power.back,
  });
}

const NUM = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const LIST = new Intl.ListFormat('es-AR', { type: 'conjunction' });
const capitalize = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

// Qué revisar después de "no cierra con…". La altura no tiene: nunca pasa por fit, solo avisa 'range' o 'proportions'.
type CheckedKey = Exclude<Key, 'height'>;
const CHECK_HINT: Record<CheckedKey, string> = {
  weight: 'Revisá esas medidas. Para la cadera y las piernas, la figura usa {v}.',
  neck: 'Revisá la medida: va a mitad del cuello, sin apretar. La figura usa {v}.',
  chest: 'Revisá la medida: a la altura de las tetillas, después de soltar el aire. La figura usa {v}.',
  arm: 'Revisá la medida: brazo relajado, a mitad del bíceps. La figura usa {v}.',
  waist: 'Revisá la medida: a la altura del ombligo, sin meter la panza. La figura usa {v}.',
  // Un solo texto para las dos puntas: el aviso no dice si la espalda era más chica o más grande que lo dibujado.
  back: 'Revisá esas medidas: la espalda rodea el cuerpo entero por los hombros, con los brazos al costado. La figura usa {v}.',
};

/** El texto del aviso, en voseo y con los números como se muestran en la Argentina. */
export function bodyNoticeText(n: BodyNotice): string {
  const { unit } = BODY_LABELS[n.key];
  const v = `${NUM.format(n.value)} ${unit}`;
  switch (n.kind) {
    case 'range': {
      const { min, max } = BODY_LIMITS[n.key];
      return `Este valor está fuera de lo que se puede cargar (${NUM.format(min)} a ${NUM.format(max)} ${unit}). Revisalo antes de guardar: la figura usa ${v}.`;
    }
    case 'proportions':
      return `Con menos de ${statureEvalCm[0]} cm o más de ${statureEvalCm[1]} cm, las proporciones de la figura son aproximadas.`;
    case 'figure': {
      const name = BODY_WITH_ARTICLE[n.key];
      const it = name.startsWith('la ') ? 'mostrarla' : 'mostrarlo';
      return `${capitalize(name)} es posible, pero la figura no llega a ${it} así: usa ${v}. Tus números no cambian.`;
    }
    case 'check': {
      // Nombra todas las medidas contra las que se comparó, así el aviso no le echa la culpa a la que no es.
      const against = LIST.format(n.related.map((k) => `tu ${BODY_LABELS[k].label.toLowerCase()}`));
      const hint = CHECK_HINT[n.key as CheckedKey].replace('{v}', v);
      return `${capitalize(BODY_WITH_ARTICLE[n.key])} no cierra con ${against}. ${hint}`;
    }
  }
}
