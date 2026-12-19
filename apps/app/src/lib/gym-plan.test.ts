import { describe, expect, it } from 'vitest';
import { atLimit, betaOnly, canExport, canUse, nearLimit, overLimit, type GymPlan } from './gym-plan';

describe('nearLimit / atLimit', () => {
  it.each([
    [89, false, false],
    [90, true, false],
    [100, true, true],
    [101, true, true],
  ])('max 100, usados %i', (used, near, at) => {
    expect(nearLimit(used, 100)).toBe(near);
    expect(atLimit(used, 100)).toBe(at);
  });

  it('sin tope nunca avisa ni frena', () => {
    for (const used of [0, 90, 100, 1_000_000]) {
      expect(nearLimit(used, null)).toBe(false);
      expect(atLimit(used, null)).toBe(false);
    }
  });

  // Topes reales del plan: el aviso arranca en el 90 % redondeado hacia arriba.
  it.each([
    [2, 2],
    [5, 5],
    [15, 14],
    [10, 9],
    [30, 27],
  ])('tope %i: avisa desde %i', (max, from) => {
    expect(nearLimit(from - 1, max)).toBe(false);
    expect(nearLimit(from, max)).toBe(true);
    expect(atLimit(max - 1, max)).toBe(false);
    expect(atLimit(max, max)).toBe(true);
    expect(atLimit(max + 1, max)).toBe(true);
  });
});

describe('overLimit', () => {
  it('solo por encima del tope (Max con 7 de equipo que pasa a Estándar, tope 5)', () => {
    expect(overLimit(7, 5)).toBe(true);
    expect(overLimit(5, 5)).toBe(false);
    expect(overLimit(4, 5)).toBe(false);
    expect(overLimit(1_000, null)).toBe(false);
  });
});

describe('canUse', () => {
  const plan = {
    plan_code: 'free',
    plan_name: 'Free',
    early_access: false,
    features: {
      csv_export: { enabled: true, label: 'Exportar a CSV', beta: false, min_plan: 'Free' },
      multi_branch: { enabled: false, label: 'Sedes adicionales', beta: false, min_plan: 'Max' },
    },
    limits: {
      members: { used: 0, max: 10 },
      staff: { used: 1, max: null },
      branches: { used: 1, max: 1 },
      csv_exports_today: { used: 0, max: 10 },
    },
  } satisfies GymPlan;

  it('prendida, apagada, desconocida y sin plan', () => {
    expect(canUse(plan, 'csv_export')).toBe(true);
    expect(canUse(plan, 'multi_branch')).toBe(false);
    expect(canUse(plan, 'inventada')).toBe(false);
    expect(canUse(null, 'csv_export')).toBe(false);
  });

  it('exportar: con la función, o sin ella solo en solo lectura por exceso', () => {
    const free = {
      ...plan,
      features: { ...plan.features, csv_export: { ...plan.features.csv_export, enabled: false } },
    };
    expect(canExport(plan, null)).toBe(true);
    expect(canExport(free, null)).toBe(false);
    expect(canExport(free, 'suspended')).toBe(false);
    expect(canExport(free, 'over_limit')).toBe(true);
  });

  it('en prueba: solo si está en beta, apagada y el plan incluye el acceso anticipado (Max fuera del grupo)', () => {
    const report = { enabled: false, label: 'Informe', beta: true, min_plan: 'Max' };
    const max = {
      ...plan,
      plan_name: 'Max',
      features: { ...plan.features, owner_report: report, early_access: { ...report, beta: false, enabled: true } },
    };
    expect(betaOnly(max, 'owner_report')).toBe(true);
    // En el grupo: la tiene.
    expect(betaOnly({ ...max, features: { ...max.features, owner_report: { ...report, enabled: true } } }, 'owner_report')).toBe(false);
    // Sin beta: es el cartel de siempre.
    expect(betaOnly({ ...max, features: { ...max.features, owner_report: { ...report, beta: false } } }, 'owner_report')).toBe(false);
    // Un plan sin acceso anticipado ve "Disponible en el plan Max".
    expect(betaOnly({ ...plan, features: { ...plan.features, owner_report: report } }, 'owner_report')).toBe(false);
    expect(betaOnly(null, 'owner_report')).toBe(false);
  });
});
