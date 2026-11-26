import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const signInWithPassword = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { signInWithPassword } }) }));

const { POST } = await import('./route');

const login = async (error: { status?: number } | null) => {
  signInWithPassword.mockResolvedValue({ error });
  const body = new FormData();
  body.set('email', 'equipo@example.com');
  body.set('password', 'una-clave-larga');
  const res = await POST(new NextRequest('http://localhost/auth/login', { method: 'POST', body }));
  expect(res.status).toBe(303);
  const to = new URL(res.headers.get('location')!);
  return to.pathname + to.search;
};

describe('login de la Admin', () => {
  it('entra y va a /gimnasios', async () => {
    expect(await login(null)).toBe('/gimnasios');
  });

  it('credenciales inválidas (400) → "Email o contraseña incorrectos"', async () => {
    expect(await login({ status: 400 })).toBe('/login?error=1');
  });

  it.each([429, 0, 500, 503, undefined])('con estado %s no culpa a la contraseña', async (status) => {
    expect(await login({ status })).toBe('/login?error=servicio');
  });
});
