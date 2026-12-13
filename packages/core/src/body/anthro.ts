// ANSUR II (2012; Gordon et al. 2014, dominio público): subconjunto de lo que genera tools/body-model/ansur-fit.py.
// y = exp(a)·x1^b1·x2^b2… (cm, kg, IMC); sd = desvío del residuo en log natural. El brazo es el relajado estimado.
export const ANSUR = {
  guards: { statureEvalCm: [145, 205], bmiEff: [15, 50], clampSd: 3.5, neckScale: [0.75, 1.3] },
  male: {
    // Exponentes de peso de expectedFromHeightWeight, a estatura fija (bíceps flexionado).
    weightPowers: { neck: 0.350976, chest: 0.508421, arm: 0.548539, waist: 0.727709, back: 0.283705 },
    lengthByStature: {
      leg: { a: -1.8024, b: { stature: 1.2073 } },
      vertexSuprasternale: { a: -0.066241, b: { stature: 0.68185 } },
      headHeight: { a: 1.245, b: { stature: 0.36421 } },
      armToWrist: { a: -1.3784, b: { stature: 1.0598 } },
      hand: { a: -1.625, b: { stature: 0.88731 } },
      foot: { a: -1.3087, b: { stature: 0.89166 } },
      headCirc: { a: 2.7766, b: { stature: 0.24649 } },
    },
    weight: {
      no_biceps5: {
        a: -9.3359,
        b: { stature: 0.96248, chest: 0.46642, waist: 0.57352, neck: 0.26302, shoulder: 0.64057 },
      },
      h_chest_waist3: { a: -8.5291, b: { stature: 1.1314, chest: 0.99307, waist: 0.54911 }, sd: 0.04509 },
    },
    weightSdCivil: 0.038511,
    ratioPcts: { 'arm_relaxed_est/chest': { '0.5': 0.26353, '50': 0.31337, '99.5': 0.37399 } },
    conditional: {
      'shoulder~chest+stature': { a: 0.97771, b: { chest: 0.51981, stature: 0.26484 }, sd: 0.027175 },
      'neck~chest+bmi': { a: 1.5912, b: { chest: 0.31181, bmi: 0.19243 }, sd: 0.037042 },
      'biacromial~all6': {
        a: -1.8779,
        b: { stature: 0.37295, weight: -0.10791, chest: -0.10268, waist: 0.017153, neck: -0.019903, shoulder: 0.97091 },
        sd: 0.023912,
      },
    },
    // Con la altura y el peso solos (modelo simple): las demás medidas no mueven lo que no se mide.
    unmeasured: {
      buttock: { simple: { a: 3.897, b: { stature: -0.24763, weight: 0.45192 } } },
      thigh: { simple: { a: 4.3695, b: { stature: -0.53818, weight: 0.57328 } } },
      lower_thigh: { simple: { a: 3.2447, b: { stature: -0.29311, weight: 0.44617 } } },
      calf: { simple: { a: 3.4505, b: { stature: -0.31493, weight: 0.41564 } } },
      wrist: { simple: { a: 0.69074, b: { stature: 0.2551, weight: 0.19327 } } },
      ankle: { simple: { a: 1.6156, b: { stature: 0.058587, weight: 0.27334 } } },
    },
  },
  female: {
    weightPowers: { neck: 0.304893, chest: 0.523263, arm: 0.631602, waist: 0.718632, back: 0.258692 },
    lengthByStature: {
      leg: { a: -1.9041, b: { stature: 1.2298 } },
      vertexSuprasternale: { a: -0.10231, b: { stature: 0.68703 } },
      headHeight: { a: 1.0952, b: { stature: 0.38638 } },
      armToWrist: { a: -1.6378, b: { stature: 1.1092 } },
      hand: { a: -1.7245, b: { stature: 0.90717 } },
      foot: { a: -1.5056, b: { stature: 0.92464 } },
      headCirc: { a: 2.6197, b: { stature: 0.27633 } },
    },
    weight: {
      no_biceps5: {
        a: -9.5079,
        b: { stature: 1.0311, chest: 0.36357, waist: 0.52105, neck: 0.33346, shoulder: 0.71774 },
      },
      h_chest_waist3: { a: -8.6473, b: { stature: 1.3782, chest: 0.64823, waist: 0.64852 }, sd: 0.059711 },
    },
    weightSdCivil: 0.05616,
    ratioPcts: { 'arm_relaxed_est/chest': { '0.5': 0.26013, '50': 0.31173, '99.5': 0.37025 } },
    conditional: {
      'shoulder~chest+stature': { a: 0.81105, b: { chest: 0.37977, stature: 0.4112 }, sd: 0.031932 },
      'neck~chest+bmi': { a: 1.7689, b: { chest: 0.25454, bmi: 0.17588 }, sd: 0.037332 },
      'biacromial~all6': {
        a: -2.0534,
        b: { stature: 0.41414, weight: -0.11168, chest: -0.10086, waist: -0.022095, neck: -0.035227, shoulder: 1.0128 },
        sd: 0.028953,
      },
    },
    // Con la altura y el peso solos (modelo simple): las demás medidas no mueven lo que no se mide.
    unmeasured: {
      buttock: { simple: { a: 4.1877, b: { stature: -0.29552, weight: 0.46169 } } },
      thigh: { simple: { a: 4.422, b: { stature: -0.53509, weight: 0.57567 } } },
      lower_thigh: { simple: { a: 3.5013, b: { stature: -0.37456, weight: 0.49794 } } },
      calf: { simple: { a: 3.1056, b: { stature: -0.23902, weight: 0.41121 } } },
      wrist: { simple: { a: 0.48885, b: { stature: 0.28765, weight: 0.18669 } } },
      ankle: { simple: { a: 1.5431, b: { stature: 0.0906, weight: 0.25331 } } },
    },
    expectedFromHeightWeight: { shoulder: { a: 3.223, b: { stature: 0.063109, weight: 0.25869 } } },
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
