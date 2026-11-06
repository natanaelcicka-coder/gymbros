import { describe, expect, it } from 'vitest';
import { safeNextPath } from './url';
import { homeFor, type Workspace } from './workspaces';
import { signInSchema, signUpSchema } from './schemas/auth';
import { onboardingSchema } from './schemas/profile';

describe('safeNextPath', () => {
  it.each(['/panel', '/panel/gym-x/socios', '/i/abc?x=1'])('acepta %s', (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    'https://otro.com',
    '//otro.com',
    '/\\otro.com',
    'javascript:alert(1)',
    'panel',
    '',
    null,
    undefined,
    '/panel\u0000',
  ])('rechaza %s y cae en /inicio', (path) => {
    expect(safeNextPath(path)).toBe('/inicio');
  });

  it('usa el fallback que le piden', () => {
    expect(safeNextPath(null, '/onboarding')).toBe('/onboarding');
  });
});

const base: Workspace = {
  user_id: 'u',
  aal: 'aal1',
  has_profile: true,
  has_phone: true,
  platform_role: null,
  staff: [],
  memberships: [],
};

describe('homeFor', () => {
  it('sin perfil va al onboarding', () => {
    expect(homeFor({ ...base, has_profile: false })).toBe('/onboarding');
    expect(homeFor(null)).toBe('/onboarding');
  });

  it('staff sin MFA va a activarlo', () => {
    const staff = [{ gym_id: 'g', gym_name: 'Gym', slug: 'gym', role: 'owner' }];
    expect(homeFor({ ...base, staff })).toBe('/seguridad/mfa');
    expect(homeFor({ ...base, staff, aal: 'aal2' })).toBe('/panel');
  });

  it('un socio va a su inicio', () => {
    expect(homeFor(base)).toBe('/inicio');
  });
});

describe('esquemas de auth', () => {
  it('normaliza el email y exige 10 caracteres de contraseña', () => {
    const parsed = signUpSchema.safeParse({
      email: '  Ana@Gym.COM ',
      password: '1234567890',
    });
    expect(parsed.success && parsed.data.email).toBe('ana@gym.com');
    expect(signUpSchema.safeParse({ email: 'ana@gym.com', password: 'corta' }).success).toBe(false);
  });

  it('en el login no exige el mínimo: la cuenta ya existe', () => {
    expect(signInSchema.safeParse({ email: 'ana@gym.com', password: 'x' }).success).toBe(true);
    expect(signInSchema.safeParse({ email: 'no-es-email', password: 'x' }).success).toBe(false);
  });
});

describe('esquema de onboarding', () => {
  it('acepta nombre, teléfono y las dos casillas', () => {
    const ok = onboardingSchema.safeParse({
      displayName: '  Ana Gómez ',
      phone: '11 5555 5555',
      adult: true,
      acceptTerms: true,
    });
    expect(ok.success && ok.data.displayName).toBe('Ana Gómez');
  });

  it('exige ser mayor y aceptar los términos', () => {
    const base = { displayName: 'Ana', phone: '1155555555' };
    expect(onboardingSchema.safeParse({ ...base, adult: false, acceptTerms: true }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...base, adult: true, acceptTerms: false }).success).toBe(false);
  });

  it('no deja el nombre ni el teléfono vacíos', () => {
    expect(onboardingSchema.safeParse({ displayName: ' ', phone: '1', adult: true, acceptTerms: true }).success).toBe(
      false,
    );
  });
});
