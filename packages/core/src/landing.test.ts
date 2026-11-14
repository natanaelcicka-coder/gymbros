import { describe, expect, it } from 'vitest';
import {
  BASE_INCLUDES,
  LANDING_DEFAULT,
  landingPlan,
  landingSchema,
  pricingMatches,
  sniffImage,
  whatsappUrl,
} from './landing';

describe('landing', () => {
  it('el contenido de fábrica valida', () => {
    expect(landingSchema.safeParse(LANDING_DEFAULT).success).toBe(true);
  });

  it('rechaza textos vacíos, íconos desconocidos y rutas de imagen fuera de img/', () => {
    const bad = structuredClone(LANDING_DEFAULT);
    bad.hero.titleLead = '   ';
    expect(landingSchema.safeParse(bad).success).toBe(false);

    const badIcon = structuredClone(LANDING_DEFAULT);
    (badIcon.features.items[0] as { icon: string }).icon = 'skull';
    expect(landingSchema.safeParse(badIcon).success).toBe(false);

    const badImage = structuredClone(LANDING_DEFAULT);
    badImage.hero.image = '../content.json';
    expect(landingSchema.safeParse(badImage).success).toBe(false);
  });

  it('WhatsApp: lo publicado antes sigue valiendo y sin número no hay botón', () => {
    const { whatsapp: _, ...old } = LANDING_DEFAULT;
    const parsed = landingSchema.parse(old);
    expect(whatsappUrl(parsed.whatsapp)).toBeNull();
    expect(whatsappUrl({ number: '5491112345678', message: 'Hola, ¿cómo es?' })).toBe(
      'https://wa.me/5491112345678?text=Hola%2C%20%C2%BFc%C3%B3mo%20es%3F',
    );
    expect(
      landingSchema.safeParse({ ...LANDING_DEFAULT, whatsapp: { number: '+54 9 11', message: 'x' } }).success,
    ).toBe(false);
  });

  it('reconoce la imagen por sus bytes, no por el nombre', () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('png');
    expect(sniffImage(new TextEncoder().encode('RIFF0000WEBPVP8 '))).toBe('webp');
    expect(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(sniffImage(new Uint8Array([]))).toBeNull();
  });

  // La matriz del 13/11/2026, como la lee publishLanding (funciones en el orden del catálogo).
  const CATALOG = [
    ['member_import', 'Importar socios desde una planilla'],
    ['scheduled_price_increases', 'Aumentos de precios programados'],
    ['medical_clearance', 'Apto físico'],
    ['csv_export', 'Exportar a CSV'],
    ['custom_branding', 'Carnet sin la marca GymBrOS'],
    ['multi_branch', 'Sedes adicionales'],
    ['early_access', 'Acceso anticipado a las novedades'],
    ['roadmap_votes', 'Votar qué construimos después'],
    ['owner_report', 'Informe periódico al dueño'],
    ['cash_alerts', 'Alertas de caja'],
    ['revenue_projection', 'Proyección de ingresos'],
    ['auto_rules', 'Avisos automáticos para motivar a tus socios'],
  ] as const;
  // Desde sedes en adelante, solo Max.
  const MAX_ONLY = new Set<string>(CATALOG.slice(5).map(([c]) => c));
  const plan = (
    code: string,
    name: string,
    price: string,
    members: number | null,
    staff: number | null,
    csv: number | null,
  ) => ({
    code,
    name,
    monthly_price: price,
    max_active_members: members,
    max_staff: staff,
    max_csv_exports_per_day: csv,
    features: CATALOG.map(([c, label]) => ({
      code: c,
      label,
      enabled: MAX_ONLY.has(c) ? code === 'max' : code !== 'free',
    })),
  });
  const PLANS = [
    plan('free', 'Free', '0', 10, 2, 10),
    plan('estandar', 'Estándar', '50000', 100, 5, 10),
    plan('plus', 'Plus', '100000', 599, 15, 30),
    plan('max', 'Max', '130000', null, null, null),
  ];
  const built = PLANS.map((p, i) => landingPlan(p, PLANS[i - 1] ?? null));

  it('arma precio, socios y lo incluido de cada plan', () => {
    expect(built[2]!.price.replace(/\s/g, ' ')).toBe('$ 100.000');
    expect(built[2]!.members).toBe('Hasta 599 socios activos');
    expect(built[3]!.members).toBe('Socios sin límite');
    // Lo de fábrica coincide con la matriz: así la landing sin publicar no promete otra cosa.
    expect(built.map((p) => p.includes)).toEqual(LANDING_DEFAULT.pricing.plans.map((p) => p.includes));
    expect(built[0]!.includes.slice(0, BASE_INCLUDES.length)).toEqual(BASE_INCLUDES);
    expect(built[0]!.includes).not.toContain('Importar socios desde una planilla');
    expect(built[1]!.includes[0]).toBe('Todo lo de Free');
  });

  it('una función en beta no entra en lo incluido', () => {
    const max = PLANS[3]!;
    const beta = {
      ...max,
      features: max.features.map((f) => ({ ...f, beta: f.code === 'cash_alerts' })),
    };
    expect(landingPlan(beta, PLANS[2]!).includes).not.toContain('Alertas de caja');
    const out = { ...beta, features: beta.features.map((f) => ({ ...f, beta: false })) };
    expect(landingPlan(out, PLANS[2]!).includes).toContain('Alertas de caja');
  });

  const withFeature = (p: (typeof PLANS)[number], code: string, enabled: boolean) => ({
    ...p,
    features: p.features.map((f) => (f.code === code ? { ...f, enabled } : f)),
  });

  it('si Plus pierde algo que Estándar tiene, la tarjeta de Plus lista todo y no dice Todo lo de Estándar', () => {
    const plus = landingPlan(withFeature(PLANS[2]!, 'medical_clearance', false), PLANS[1]!);
    expect(plus.includes).toEqual([
      ...BASE_INCLUDES,
      'Hasta 15 usuarios del equipo',
      '30 exportaciones CSV por día',
      'Importar socios desde una planilla',
      'Aumentos de precios programados',
      'Carnet sin la marca GymBrOS',
    ]);
    // Perder las exportaciones también cuenta: su renglón es el del límite, no el de la función.
    const noCsv = landingPlan(withFeature(PLANS[2]!, 'csv_export', false), PLANS[1]!).includes;
    expect(noCsv).not.toContain('Todo lo de Estándar');
    expect(noCsv.join()).not.toContain('exportaciones');
    expect(noCsv).toContain('Apto físico');
  });

  it('si no pierde nada, queda igual que antes', () => {
    expect(built[2]!.includes).toEqual([
      'Todo lo de Estándar',
      'Hasta 15 usuarios del equipo',
      '30 exportaciones CSV por día',
    ]);
    // Que el anterior tenga menos no cambia nada: el plan sigue teniendo todo lo de él.
    const lessBefore = withFeature(PLANS[1]!, 'medical_clearance', false);
    expect(landingPlan(PLANS[2]!, lessBefore).includes).toEqual([
      'Todo lo de Estándar',
      'Hasta 15 usuarios del equipo',
      '30 exportaciones CSV por día',
      'Apto físico',
    ]);
  });

  it('agregar una función a un plan aparece en su tarjeta', () => {
    const plus = landingPlan(withFeature(PLANS[2]!, 'cash_alerts', true), PLANS[1]!);
    expect(plus.includes[0]).toBe('Todo lo de Estándar');
    expect(plus.includes).toContain('Alertas de caja');
    expect(landingPlan(withFeature(PLANS[0]!, 'member_import', true), null).includes).toContain(
      'Importar socios desde una planilla',
    );
  });

  it('la lista completa del plan más grande entra en el esquema', () => {
    // Max sin una función de Plus lista todo: lo base, los dos límites y el resto del catálogo.
    const max = landingPlan(withFeature(PLANS[3]!, 'member_import', false), PLANS[2]!);
    expect(max.includes).toHaveLength(BASE_INCLUDES.length + 2 + CATALOG.length - 2);
    const content = structuredClone(LANDING_DEFAULT);
    content.pricing.plans = [max];
    expect(landingSchema.safeParse(content).success).toBe(true);
  });

  it('pricingMatches: iguales sí; con otro precio o límite, no', () => {
    expect(pricingMatches(built, built)).toBe(true);
    expect(pricingMatches(built, built.slice(1))).toBe(false);
    const otherPrice = built.map((p, i) => (i === 1 ? { ...p, price: '$ 60.000' } : p));
    expect(pricingMatches(built, otherPrice)).toBe(false);
    const otherStaff = PLANS.map((p) => (p.code === 'plus' ? { ...p, max_staff: 20 } : p));
    expect(
      pricingMatches(
        built,
        otherStaff.map((p, i) => landingPlan(p, otherStaff[i - 1] ?? null)),
      ),
    ).toBe(false);
  });

  it('lo publicado antes de code, includes y comingSoon sigue validando', () => {
    const old = structuredClone(LANDING_DEFAULT) as unknown as {
      pricing: { plans: Record<string, unknown>[]; comingSoon?: unknown };
    };
    old.pricing.plans = old.pricing.plans.map(({ name, price, members }) => ({ name, price, members }));
    delete old.pricing.comingSoon;
    const parsed = landingSchema.parse(old);
    expect(parsed.pricing.plans[0]).toMatchObject({ code: '', includes: [], comingSoon: [] });
    expect(parsed.pricing.comingSoon).toEqual(LANDING_DEFAULT.pricing.comingSoon);
  });
});
