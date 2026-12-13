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
  courtesy_until: null,
  base_plan_name: 'Gratis',
  base_max_active_members: 10,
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

  // En cortesía my_gym_access devuelve el plan regalado (Max, sin tope) y el propio en base_*.
  const courtesy: GymAccess = {
    ...base,
    plan_code: 'max',
    plan_name: 'Max',
    max_active_members: null,
    courtesy_until: '2027-01-31',
    base_plan_name: 'Estándar',
    base_max_active_members: 100,
  };

  it('cortesía: solo al dueño, todo el tiempo que dura y sin link si su plan le alcanza', () => {
    expect(planBanner(courtesy, TODAY, true, true)).toEqual({
      kind: 'courtesy',
      choosePlan: false,
      text: 'Tenés el plan Max de cortesía hasta el 31/01/2027, sin cargo. Después seguís en tu plan Estándar.',
    });
    expect(planBanner(courtesy, TODAY, false, true)).toBeNull();
    // Vigente o no lo decide la base: sin fecha no hay cartel, aunque queden los datos del plan propio.
    expect(planBanner({ ...courtesy, courtesy_until: null }, TODAY, true, true)).toBeNull();
    // No cuenta días: con la fecha ya pasada para el reloj del cliente sigue mostrando lo que dijo la base.
    expect(planBanner({ ...courtesy, courtesy_until: '2026-12-01' }, TODAY, true, true)?.kind).toBe('courtesy');
  });

  it('cortesía: si su plan propio ya es el mismo, lo dice sin "después seguís"', () => {
    const same = { ...courtesy, base_plan_name: 'Max', base_max_active_members: null };
    expect(planBanner(same, TODAY, true, true)).toEqual({
      kind: 'courtesy',
      choosePlan: false,
      text: 'Tu plan Max es sin cargo hasta el 31/01/2027, de cortesía.',
    });
  });

  it('cortesía: si hoy supera su plan propio, avisa y ofrece elegir plan', () => {
    expect(planBanner({ ...courtesy, active_members: 130 }, TODAY, true, true)).toEqual({
      kind: 'courtesy',
      choosePlan: true,
      text: 'Tenés el plan Max de cortesía hasta el 31/01/2027, sin cargo. Después seguís en tu plan Estándar. Hoy tenés 130 socios activos y tu plan Estándar permite 100: elegí un plan más grande antes de esa fecha para no quedar en solo lectura.',
    });
    // El límite justo le alcanza.
    expect(planBanner({ ...courtesy, active_members: 100 }, TODAY, true, true)?.choosePlan).toBe(false);
  });

  it('cortesía: pierde contra suspendido, solo lectura, exceso y prueba', () => {
    const kind = (extra: Partial<GymAccess>) => planBanner({ ...courtesy, ...extra }, TODAY, true, true)?.kind;
    expect(kind({ write_block: 'suspended', writable: false })).toBe('suspended');
    expect(kind({ write_block: 'over_limit', writable: false })).toBe('read_only');
    expect(
      kind({ active_members: 40, max_active_members: 10, over_limit_since: '2026-12-01', read_only_on: '2026-12-08' }),
    ).toBe('over_limit');
    expect(kind({ subscription_status: 'trialing', trial_ends_on: '2026-12-12' })).toBe('trial');
  });
});

describe('planTooSmallReason', () => {
  const usage = { members: 40, branches: 2, staff: 4 };
  const max = { max_active_members: null, max_branches: null, max_staff: null };
  it('dice qué es lo que no entra', () => {
    expect(planTooSmallReason({ max_active_members: 10, max_branches: 1, max_staff: 2 }, usage, max)).toBe(
      'Tenés 40 socios activos: este plan permite 10.',
    );
    expect(planTooSmallReason({ max_active_members: 100, max_branches: 1, max_staff: 2 }, usage, max)).toBe(
      'Tenés 2 sedes activas: este plan permite 1.',
    );
    expect(planTooSmallReason({ max_active_members: 100, max_branches: null, max_staff: 2 }, usage, max)).toBe(
      'Tenés 4 personas en el equipo: este plan permite 2.',
    );
  });
  it('al salir de la prueba solo frenan los socios: el equipo y las sedes de más quedan', () => {
    expect(planTooSmallReason({ max_active_members: 100, max_branches: 1, max_staff: 2 }, usage, max, true)).toBeNull();
    expect(planTooSmallReason({ max_active_members: 10, max_branches: 1, max_staff: 2 }, usage, max, true)).toBe(
      'Tenés 40 socios activos: este plan permite 10.',
    );
  });
  it('la prueba venció sola (quedó en Gratis con 7 de equipo y 3 sedes): subir a Estándar o Plus no frena', () => {
    const free = { max_active_members: 50, max_branches: 1, max_staff: 2 };
    const big = { members: 10, branches: 3, staff: 7 };
    expect(planTooSmallReason({ max_active_members: 100, max_branches: 1, max_staff: 5 }, big, free)).toBeNull();
    expect(planTooSmallReason({ max_active_members: 300, max_branches: 1, max_staff: 15 }, big, free)).toBeNull();
    // Bajar de verdad sí frena: de Estándar a Gratis con 7 de equipo.
    expect(planTooSmallReason(free, big, { max_active_members: 100, max_branches: 1, max_staff: 5 })).toBe(
      'Tenés 7 personas en el equipo: este plan permite 2.',
    );
  });
  it('null es sin límite, y el límite justo alcanza', () => {
    expect(
      planTooSmallReason({ max_active_members: null, max_branches: null, max_staff: null }, usage, max),
    ).toBeNull();
    expect(planTooSmallReason({ max_active_members: 40, max_branches: 2, max_staff: 4 }, usage, max)).toBeNull();
  });
});

describe('discountActive', () => {
  it('vale hasta el último día inclusive', () => {
    expect(discountActive({ discount_percent: 20, discount_until: TODAY }, TODAY)).toBe(true);
    expect(discountActive({ discount_percent: 20, discount_until: '2026-12-04' }, TODAY)).toBe(false);
    expect(discountActive({ discount_percent: null, discount_until: null }, TODAY)).toBe(false);
  });
});
