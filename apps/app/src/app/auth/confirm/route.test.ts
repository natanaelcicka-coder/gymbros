import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const auth = { verifyOtp: vi.fn(), updateUser: vi.fn() };
vi.mock('@gymbros/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  homeFor: () => '/inicio',
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces: async () => [] }));

const { GET } = await import('./route');

const APP = 'http://localhost:3000';
const TOKEN = 'ab12'.repeat(14); // 56 hexa, como el sha224 de Auth
const CREATED = '2026-11-01T10:00:00.000Z';
const confirm = async (query: Record<string, string>) => {
  const response = await GET(new NextRequest(`${APP}/auth/confirm?${new URLSearchParams(query)}`));
  return response.headers.get('location');
};
const verified = (confirmationSentAt?: string) =>
  auth.verifyOtp.mockResolvedValue({
    data: { user: { created_at: CREATED, confirmation_sent_at: confirmationSentAt } },
    error: null,
  });

describe('/auth/confirm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.updateUser.mockResolvedValue({ error: null });
  });

  it('alta normal: confirma y sigue a next sin tocar la contraseña', async () => {
    verified('2026-11-01T10:00:01.000Z');
    expect(await confirm({ next: '/g/mi-gym', token_hash: TOKEN, type: 'signup' })).toBe(`${APP}/g/mi-gym`);
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: 'signup', token_hash: TOKEN });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it.each(['signup', 'email'])(
    'segundo registro (%s): anula la contraseña guardada y manda a elegir una',
    async (type) => {
      verified('2026-11-02T10:00:00.000Z');
      expect(await confirm({ next: '/g/mi-gym', token_hash: `pkce_${TOKEN}`, type })).toBe(
        `${APP}/auth/reset?next=%2Fg%2Fmi-gym`,
      );
      const { password } = auth.updateUser.mock.calls[0]![0];
      expect(password).toMatch(/^[\w-]{43}$/);
    },
  );

  it('segundo registro a los 10 s (Auth deja reenviar antes del minuto): también anula la contraseña', async () => {
    verified('2026-11-01T10:00:10.000Z');
    expect(await confirm({ next: '/g/mi-gym', token_hash: TOKEN, type: 'signup' })).toBe(
      `${APP}/auth/reset?next=%2Fg%2Fmi-gym`,
    );
    expect(auth.updateUser).toHaveBeenCalledTimes(1);
  });

  it('segundo registro: aunque falle anular la contraseña, igual manda a elegir una', async () => {
    verified('2026-11-02T10:00:00.000Z');
    auth.updateUser.mockResolvedValue({ error: { code: 'current_password_required' } });
    expect(await confirm({ next: '/inicio', token_hash: TOKEN, type: 'signup' })).toBe(
      `${APP}/auth/reset?next=%2Finicio`,
    );
  });

  it('recuperación: va al formulario de contraseña aunque next diga otra cosa, sin pisar la actual', async () => {
    verified('2026-11-02T10:00:00.000Z');
    expect(await confirm({ next: '/auth/reset', token_hash: TOKEN, type: 'recovery' })).toBe(`${APP}/auth/reset`);
    expect(await confirm({ next: '/inicio', token_hash: TOKEN, type: 'recovery' })).toBe(
      `${APP}/auth/reset?next=%2Finicio`,
    );
    expect(await confirm({ token_hash: TOKEN, type: 'recovery' })).toBe(`${APP}/auth/reset`);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it.each([
    { token_hash: TOKEN, type: 'magiclink' },
    { token_hash: TOKEN, type: 'email_change' },
    { token_hash: TOKEN, type: 'invite' },
    { token_hash: TOKEN },
    { type: 'signup' },
    { token_hash: 'abc', type: 'signup' },
    { token_hash: `${TOKEN}<script>`, type: 'signup' },
    { token_hash: 'a'.repeat(201), type: 'signup' },
  ])('rechaza %o sin llamar a Auth', async (query) => {
    expect(await confirm({ next: '/inicio', ...query } as Record<string, string>)).toBe(`${APP}/login?error=link`);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('link vencido: vuelve al login sin llevar el token en la URL', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: 'otp_expired' } });
    expect(await confirm({ next: '/inicio', token_hash: TOKEN, type: 'signup' })).toBe(`${APP}/login?error=link`);
  });

  it('next externo no se sigue; sin next va al inicio de la persona', async () => {
    verified(CREATED);
    expect(await confirm({ next: 'https://otro.com', token_hash: TOKEN, type: 'signup' })).toBe(`${APP}/onboarding`);
    expect(await confirm({ token_hash: TOKEN, type: 'signup' })).toBe(`${APP}/inicio`);
  });
});
