// ANSUR II (2012; Gordon et al. 2014, dominio público): subconjunto de lo que genera tools/body-model/ansur-fit.py.
// y = exp(a)·x1^b1·x2^b2… (cm, kg, IMC); sd = desvío del residuo en log natural. El brazo es el relajado estimado.
export const ANSUR = {
  guards: { statureEvalCm: [145, 205], bmiEff: [15, 50], clampSd: 3.5 },
  male: {
    weight: {
      no_biceps5: {
        a: -9.3359,
        b: { stature: 0.96248, chest: 0.46642, waist: 0.57352, neck: 0.26302, shoulder: 0.64057 },
      },
      h_chest_waist3: { a: -8.5291, b: { stature: 1.1314, chest: 0.99307, waist: 0.54911 }, sd: 0.04509 },
    },
    ratioPcts: { 'arm_relaxed_est/chest': { '0.5': 0.26353, '50': 0.31337, '99.5': 0.37399 } },
    conditional: {
      'shoulder~chest+stature': { a: 0.97771, b: { chest: 0.51981, stature: 0.26484 }, sd: 0.027175 },
      'neck~chest+bmi': { a: 1.5912, b: { chest: 0.31181, bmi: 0.19243 }, sd: 0.037042 },
    },
  },
  female: {
    weight: {
      no_biceps5: {
        a: -9.5079,
        b: { stature: 1.0311, chest: 0.36357, waist: 0.52105, neck: 0.33346, shoulder: 0.71774 },
      },
      h_chest_waist3: { a: -8.6473, b: { stature: 1.3782, chest: 0.64823, waist: 0.64852 }, sd: 0.059711 },
    },
    ratioPcts: { 'arm_relaxed_est/chest': { '0.5': 0.26013, '50': 0.31173, '99.5': 0.37025 } },
    conditional: {
      'shoulder~chest+stature': { a: 0.81105, b: { chest: 0.37977, stature: 0.4112 }, sd: 0.031932 },
      'neck~chest+bmi': { a: 1.7689, b: { chest: 0.25454, bmi: 0.17588 }, sd: 0.037332 },
    },
  },
} as const;

/** Evalúa un modelo de ANSUR: exp(a)·Π x_k^b_k. */
export function ansurPredict<K extends string>(
  m: { readonly a: number; readonly b: { readonly [k in K]: number } },
  x: Record<K, number>,
): number {
  let s = m.a;
  for (const k of Object.keys(m.b) as K[]) s += m.b[k] * Math.log(x[k]);
  return Math.exp(s);
}
