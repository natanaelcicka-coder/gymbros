import { describe, expect, it } from 'vitest';
import { discountActive, planBanner, planTooSmallReason, type GymAccess } from './saas-plan';

const TODAY = '2026-12-05';
const base: GymAccess = {
  status: 'active',
  subscription_status: 'active',
  plan_code: 'free',
  plan_name: 'Gratis',
  period_end: null,
  active_members: 8,
  max_active_members: 10,
  trial_ends_on: null,
  over_limit_since: null,
  read_only_on: null,
  write_block: null,
  discount_percent: null,
  discount_until: null,
  writable: true,
};
const over = { ...base, active_members: 40, over_limit_since: '2026-12-01', read_only_on: '2026-12-08' };

describe('planBanner', () => {
  it('sin nada que avisar no muestra nada', () => {
    expect(planBanner(base, TODAY, true, true)).toBeNull();
    expect(planBanner(null, TODAY, true, true)).toBeNull();
  });

  it('suspendido gana sobre todo y no ofrece elegir plan', () => {
    const banner = planBanner({ ...over, write_block: 'suspended', writable: false }, TODAY, true, true);
    expect(banner?.kind).toBe('suspended');
    expect(banner?.choosePlan).toBe(false);
  });

  it('solo lectura: el dueño puede elegir plan; el resto avisa al dueño', () => {
    const access = { ...over, write_block: 'over_limit' as const, writable: false };
    expect(planBanner(access, TODAY, true, true)).toEqual({
      kind: 'read_only',
      choosePlan: true,
      text: 'Tu panel está en solo lectura: tenés 40 socios activos y el plan Gratis permite 10. Podés ver y exportar tus datos, y dar de baja socios. Para seguir cargando, elegí un plan o dejá 10 socios activos.',
    });
    const staff = planBanner(access, TODAY, false, true);
    expect(staff?.choosePlan).toBe(false);
    expect(staff?.text).toMatch(/dar de baja socios\. Avisale al dueño del gimnasio\.$/);
  });

  it('sin CSV en el plan (Free) no promete exportar', () => {
    const suspended = planBanner({ ...over, write_block: 'suspended' as const, writable: false }, TODAY, true, false);
    expect(suspended?.text).toMatch(
      /^Tu gimnasio está suspendido en GymBrOS\. Podés ver tus datos, pero no cargar cambios\./,
    );
    const readOnly = planBanner({ ...over, write_block: 'over_limit' as const, writable: false }, TODAY, true, false);
    expect(readOnly?.text).toContain('Podés ver tus datos y dar de baja socios.');
    for (const banner of [suspended, readOnly]) expect(banner?.text).not.toMatch(/export/);
  });

  it('aviso por exceso con la fecha en que queda en solo lectura', () => {
    expect(planBanner(over, TODAY, true, true)?.text).toBe(
      'Tenés 40 socios activos y el plan Gratis permite 10. Elegí un plan antes del 08/12/2026 o el panel queda en solo lectura.',
    );
    // Ya bajó al límite pero la tarea diaria todavía no limpió la marca.
    expect(planBanner({ ...over, active_members: 10 }, TODAY, true, true)).toBeNull();
  });

  it('prueba por vencer: solo al dueño y desde 7 días antes', () => {
    const trial = { ...base, subscription_status: 'trialing', plan_name: 'Max', max_active_members: null };
    expect(planBanner({ ...trial, trial_ends_on: '2026-12-12' }, TODAY, true, true)?.text).toBe(
      'Tu prueba del plan Max termina el 12/12/2026. Elegí tu plan para no pasar al plan Gratis.',
    );
    expect(planBanner({ ...trial, trial_ends_on: '2026-12-13' }, TODAY, true, true)).toBeNull();
    expect(planBanner({ ...trial, trial_ends_on: '2026-12-12' }, TODAY, false, true)).toBeNull();
  });
});

describe('planTooSmallReason', () => {
  const usage = { members: 40, branches: 2, staff: 4 };
  it('dice qué es lo que no entra', () => {
    expect(planTooSmallReason({ max_active_members: 10, max_branches: 1, max_staff: 2 }, usage)).toBe(
      'Tenés 40 socios activos: este plan permite 10.',
    );
    expect(planTooSmallReason({ max_active_members: 100, max_branches: 1, max_staff: 2 }, usage)).toBe(
      'Tenés 2 sedes activas: este plan permite 1.',
    );
    expect(planTooSmallReason({ max_active_members: 100, max_branches: null, max_staff: 2 }, usage)).toBe(
      'Tenés 4 personas en el equipo: este plan permite 2.',
    );
  });
  it('null es sin límite, y el límite justo alcanza', () => {
    expect(planTooSmallReason({ max_active_members: null, max_branches: null, max_staff: null }, usage)).toBeNull();
    expect(planTooSmallReason({ max_active_members: 40, max_branches: 2, max_staff: 4 }, usage)).toBeNull();
  });
});

describe('discountActive', () => {
  it('vale hasta el último día inclusive', () => {
    expect(discountActive({ discount_percent: 20, discount_until: TODAY }, TODAY)).toBe(true);
    expect(discountActive({ discount_percent: 20, discount_until: '2026-12-04' }, TODAY)).toBe(false);
    expect(discountActive({ discount_percent: null, discount_until: null }, TODAY)).toBe(false);
  });
});
