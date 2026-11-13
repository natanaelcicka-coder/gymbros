import { describe, expect, it } from 'vitest';
import { LANDING_DEFAULT, landingPlan, landingSchema, sniffImage, whatsappUrl } from './landing';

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

  it('arma el plan como se muestra', () => {
    const plan = landingPlan({ name: 'Plus', monthly_price: '100000.00', max_active_members: 1599 });
    expect(plan.price.replace(/\s/g, ' ')).toBe('$ 100.000');
    expect(plan.members).toBe('Hasta 1.599 socios activos');
    expect(landingPlan({ name: 'Max', monthly_price: '0', max_active_members: null }).members).toBe(
      'Socios sin límite',
    );
    expect(landingPlan({ name: 'Max', monthly_price: '0', max_active_members: null, max_branches: null }).members).toBe(
      'Socios sin límite · Varias sedes',
    );
    expect(landingPlan({ name: 'Plus', monthly_price: '0', max_active_members: 599, max_branches: 1 }).members).toBe(
      'Hasta 599 socios activos',
    );
  });
});
