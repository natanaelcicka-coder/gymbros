import { describe, expect, it } from 'vitest';
import { safeNextPath } from './url';
import { homeFor, mfaDaysLeft, needsMfa, type Workspace } from './workspaces';
import { changePasswordSchema, signInSchema, signUpSchema } from './schemas/auth';
import { athleteOnboardingSchema, isOwnerOnboarding, onboardingSchema } from './schemas/profile';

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
  has_mfa: false,
  platform_role: null,
  staff: [],
  memberships: [],
};

describe('homeFor', () => {
  it('sin perfil va al onboarding', () => {
    expect(homeFor({ ...base, has_profile: false })).toBe('/onboarding');
    expect(homeFor(null)).toBe('/onboarding');
  });

  const gym = { gym_id: 'g', gym_name: 'Gym', slug: 'gym', role: 'owner', mfa_required_from: '2026-11-27T12:00:00Z' };

  it('staff en los 14 días de gracia entra al panel sin MFA', () => {
    expect(homeFor({ ...base, staff: [{ ...gym, mfa_ok: true }] })).toBe('/panel');
  });

  it('staff fuera de la gracia, o con el factor activado y aal1, va al segundo factor', () => {
    expect(homeFor({ ...base, staff: [{ ...gym, mfa_ok: false }] })).toBe('/seguridad/mfa');
    expect(homeFor({ ...base, has_mfa: true, staff: [{ ...gym, mfa_ok: false }] })).toBe('/seguridad/mfa');
    expect(homeFor({ ...base, aal: 'aal2', has_mfa: true, staff: [{ ...gym, mfa_ok: true }] })).toBe('/panel');
  });

  it('con un gimnasio vencido y otro en gracia, pide el segundo factor', () => {
    const staff = [
      { ...gym, mfa_ok: true },
      { ...gym, gym_id: 'h', slug: 'h', mfa_ok: false },
    ];
    expect(needsMfa({ ...base, staff })).toBe(true);
  });

  it('cuenta los días que faltan para que sea obligatorio', () => {
    const now = new Date('2026-11-13T15:00:00Z');
    expect(mfaDaysLeft('2026-11-27T15:00:00Z', now)).toBe(14);
    expect(mfaDaysLeft('2026-11-16T12:00:00Z', now)).toBe(3);
    expect(mfaDaysLeft('2026-11-13T15:00:01Z', now)).toBe(1);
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
      acceptTerms: true,
    });
    expect(parsed.success && parsed.data.email).toBe('ana@gym.com');
    expect(signUpSchema.safeParse({ email: 'ana@gym.com', password: 'corta', acceptTerms: true }).success).toBe(false);
  });

  it('no deja crear la cuenta sin aceptar los términos', () => {
    expect(signUpSchema.safeParse({ email: 'ana@gym.com', password: '1234567890', acceptTerms: false }).success).toBe(
      false,
    );
  });

  it('en el login no exige el mínimo: la cuenta ya existe', () => {
    expect(signInSchema.safeParse({ email: 'ana@gym.com', password: 'x' }).success).toBe(true);
    expect(signInSchema.safeParse({ email: 'no-es-email', password: 'x' }).success).toBe(false);
  });

  it('el cambio de contraseña pide la misma regla (10 a 200) y que las dos coincidan', () => {
    const message = (password: string, confirm: string) =>
      changePasswordSchema.safeParse({ password, confirm }).error?.issues[0]?.message;
    expect(changePasswordSchema.safeParse({ password: '1234567890', confirm: '1234567890' }).success).toBe(true);
    expect(message('corta', 'corta')).toMatch(/al menos 10/);
    expect(message('1234567890', '1234567891')).toBe('Las contraseñas no coinciden.');
    expect(changePasswordSchema.safeParse({ password: 'a'.repeat(201), confirm: 'a'.repeat(201) }).success).toBe(false);
    // 72 bytes, no 72 letras: una ñ ocupa dos.
    expect(changePasswordSchema.safeParse({ password: 'a'.repeat(72), confirm: 'a'.repeat(72) }).success).toBe(true);
    expect(message('ñ'.repeat(37), 'ñ'.repeat(37))).toBe('La contraseña puede tener hasta 72 caracteres.');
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

  it('la figura es obligatoria para el socio y opcional para el dueño que va a crear su gimnasio', () => {
    const base = { displayName: 'Ana', phone: '1155555555', adult: true, acceptTerms: true };
    expect(onboardingSchema.safeParse(base).success).toBe(true);
    expect(onboardingSchema.safeParse({ ...base, sex: 'otro' }).success).toBe(false);
    expect(athleteOnboardingSchema.safeParse(base).error?.issues[0]?.message).toMatch(/femenino o masculino/);
    const ok = athleteOnboardingSchema.safeParse({ ...base, sex: 'female' });
    expect(ok.success && ok.data.sex).toBe('female');
  });

  it.each([
    ['/panel/nuevo', true],
    ['/panel/nuevo?nombre=Iron&usuario=iron', true],
    ['/panel/nuevos', false],
    ['/j/abc', false],
    ['', false],
  ])('isOwnerOnboarding(%s) → %s', (next, expected) => {
    expect(isOwnerOnboarding(next)).toBe(expected);
  });
});
