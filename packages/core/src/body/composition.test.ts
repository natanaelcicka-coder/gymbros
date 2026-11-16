import { describe, expect, it } from 'vitest';
import { BODY_DEFAULTS } from '../schemas/body';
import { BMI_CATEGORY_LABEL, bmiCategory, bodyMassIndex, estimateBodyComposition } from './composition';

describe('bodyMassIndex', () => {
  it('peso / altura², con un decimal', () => {
    expect(bodyMassIndex({ height: 175, weight: 78 })).toBe(25.5); // 78 / 3,0625 = 25,47
    expect(bodyMassIndex({ height: 162, weight: 60 })).toBe(22.9); // 60 / 2,6244 = 22,86
  });

  it('con una altura imposible acota en vez de dar Infinity', () => {
    expect(bodyMassIndex({ height: 0, weight: 78 })).toBe(54.2); // altura mínima 120 cm
    expect(Number.isFinite(bodyMassIndex({ height: NaN, weight: NaN }))).toBe(true);
  });
});

describe('bmiCategory (cortes OMS)', () => {
  it.each([
    [18.4, 'underweight', 'Bajo peso'],
    [18.5, 'normal', 'Peso normal'],
    [24.9, 'normal', 'Peso normal'],
    [25, 'overweight', 'Sobrepeso'],
    [29.9, 'overweight', 'Sobrepeso'],
    [30, 'obesity', 'Obesidad'],
  ] as const)('%s → %s', (bmi, category, label) => {
    expect(bmiCategory(bmi)).toBe(category);
    expect(BMI_CATEGORY_LABEL[category]).toBe(label);
  });
});

describe('estimateBodyComposition', () => {
  // A mano: Navy = 495 / (1,0324 − 0,19077·log10(50) + 0,15456·log10(175)) − 450 = 19,21
  //         RFM  = 64 − 20·175/88 = 24,23 → promedio 21,7 %
  //         grasa 78·0,217 = 16,9 kg; magra 61,1 kg; músculo 61,1·0,54 = 33,0 kg = 42,3 %
  it('hombre por defecto', () => {
    expect(estimateBodyComposition('male', BODY_DEFAULTS.male)).toEqual({
      bmi: 25.5,
      category: 'overweight',
      fatPct: 21.7,
      fatKg: 16.9,
      leanKg: 61.1,
      musclePct: 42.3,
      muscleKg: 33,
    });
  });

  // A mano: RFM = 76 − 20·162/72 = 31,0 %; grasa 18,6 kg; magra 41,4 kg; músculo 41,4·0,49 = 20,3 kg = 33,8 %
  it('mujer por defecto', () => {
    expect(estimateBodyComposition('female', BODY_DEFAULTS.female)).toEqual({
      bmi: 22.9,
      category: 'normal',
      fatPct: 31,
      fatKg: 18.6,
      leanKg: 41.4,
      musclePct: 33.8,
      muscleKg: 20.3,
    });
  });

  it('en mujeres el cuello no cambia nada (solo RFM)', () => {
    const base = estimateBodyComposition('female', BODY_DEFAULTS.female);
    expect(estimateBodyComposition('female', { ...BODY_DEFAULTS.female, neck: 45 })).toEqual(base);
  });

  it('hombre con cintura <= cuello: usa solo RFM', () => {
    // RFM = 64 − 20·120/70 = 29,7; Navy necesitaría log10(0).
    const m = { ...BODY_DEFAULTS.male, height: 120, weight: 60, waist: 70, neck: 70 };
    expect(estimateBodyComposition('male', m).fatPct).toBe(29.7);
  });

  it('acota la grasa entre 3 % y 60 %', () => {
    expect(estimateBodyComposition('male', { ...BODY_DEFAULTS.male, height: 230, waist: 40 }).fatPct).toBe(3);
    // RFM mujer = 76 − 20·120/220 = 65,1 → 60
    expect(estimateBodyComposition('female', { ...BODY_DEFAULTS.female, height: 120, waist: 220 }).fatPct).toBe(60);
  });

  it('hombre con la panza apenas mayor que el cuello: Navy se acota antes de promediar, sin caer al piso', () => {
    // RFM = 64 − 20·175/70 = 14; Navy da −105 % → 3; promedio 8,5 (sin acotar daba 3).
    const m = { ...BODY_DEFAULTS.male, waist: 70 };
    expect(estimateBodyComposition('male', { ...m, neck: 69.5 }).fatPct).toBe(8.5);
    expect(estimateBodyComposition('male', { ...m, neck: 70 }).fatPct).toBe(14);
  });

  it.each([
    [175, 76.5, 25, 'normal'], // real 24,98
    [170, 53.4, 18.5, 'underweight'], // real 18,48
    [180, 97.1, 30, 'overweight'], // real 29,97
    [160, 64, 25, 'overweight'], // 25 justos (en punto flotante la cuenta da 24,999999999999996)
    [200, 74, 18.5, 'normal'], // 18,5 justos
    [150, 67.5, 30, 'obesity'], // 30 justos
  ] as const)('%s cm y %s kg: muestra %s y la categoría sale del IMC real (%s)', (height, weight, bmi, category) => {
    const r = estimateBodyComposition('male', { ...BODY_DEFAULTS.male, height, weight });
    expect(r.bmi).toBe(bmi);
    expect(r.category).toBe(category);
  });

  it('la categoría coincide con la cuenta exacta en enteros para toda altura y peso del formulario', () => {
    // IMC = (k/10) / (H/200)² = 4000·k / H², con k = peso en décimas y H = altura en medios centímetros.
    const exact = (H: number, k: number) => {
      if (4000 * k < 18.5 * H * H) return 'underweight';
      if (4000 * k < 25 * H * H) return 'normal';
      return 4000 * k < 30 * H * H ? 'overweight' : 'obesity';
    };
    const wrong: string[] = [];
    for (let H = 240; H <= 460; H++) {
      for (let k = 300; k <= 3000; k++) {
        const m = { ...BODY_DEFAULTS.female, height: H / 2, weight: k / 10 };
        if (estimateBodyComposition('female', m).category !== exact(H, k)) wrong.push(`${H / 2} cm, ${k / 10} kg`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('lo que se muestra cierra: grasa + magra = peso', () => {
    const r = estimateBodyComposition('male', { ...BODY_DEFAULTS.male, weight: 83.7, waist: 93.5 });
    expect(Math.round((r.fatKg + r.leanKg) * 10) / 10).toBe(83.7);
  });

  // Con los rangos de lo guardado (BODY_STORED_LIMITS): mismos números que antes de angostar BODY_LIMITS (15/11/2026).
  it('una medición vieja fuera del rango nuevo da los mismos números que antes', () => {
    const old = { back: 60, weight: 300, neck: 70, height: 120 };
    expect(estimateBodyComposition('male', { ...BODY_DEFAULTS.male, ...old })).toEqual({
      bmi: 208.3,
      category: 'obesity',
      fatPct: 19.9,
      fatKg: 59.7,
      leanKg: 240.3,
      musclePct: 43.3,
      muscleKg: 129.8,
    });
    expect(estimateBodyComposition('female', { ...BODY_DEFAULTS.female, ...old })).toEqual({
      bmi: 208.3,
      category: 'obesity',
      fatPct: 42.7,
      fatKg: 128.1,
      leanKg: 171.9,
      musclePct: 28.1,
      muscleKg: 84.2,
    });
  });

  it.each([0, -5, NaN, Infinity, -Infinity, 1e9])('nunca devuelve NaN ni Infinity con todo en %s', (value) => {
    const m = { height: value, weight: value, neck: value, chest: value, arm: value, waist: value, back: value };
    for (const sex of ['male', 'female'] as const) {
      const { category, ...numbers } = estimateBodyComposition(sex, m);
      expect(BMI_CATEGORY_LABEL[category]).toBeDefined();
      for (const n of Object.values(numbers)) expect(Number.isFinite(n)).toBe(true);
    }
  });
});
