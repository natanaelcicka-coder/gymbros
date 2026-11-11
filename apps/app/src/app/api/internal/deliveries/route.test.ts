import { beforeEach, describe, expect, it, vi } from 'vitest';

const createSecretClient = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({ decryptField: vi.fn() }));
vi.mock('@/server/privileged/supabase-secret', () => ({ createSecretClient }));

const { POST } = await import('./route');
const { isPublic } = await import('../../../../proxy');

const post = (authorization?: string) =>
  POST(
    new Request('http://localhost/api/internal/deliveries', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    }),
  );

describe('worker de avisos: autorización', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'test-secret';
  });

  it('el proxy no lo manda al login: la ruta responde por sí misma', () => {
    expect(isPublic('/api/internal/deliveries')).toBe(true);
  });

  it.each([undefined, 'Bearer otro-secreto', 'test-secret', 'Bearer '])(
    'con cabecera %j responde 401 sin tocar la base',
    async (header) => {
      const res = await post(header);
      expect(res.status).toBe(401);
      expect(res.headers.get('location')).toBeNull();
      expect(createSecretClient).not.toHaveBeenCalled();
    },
  );

  it('sin CRON_SECRET configurado nadie pasa, ni con "Bearer " vacío', async () => {
    delete process.env.CRON_SECRET;
    expect((await post('Bearer ')).status).toBe(401);
  });

  it('con el secreto correcto reclama el lote', async () => {
    createSecretClient.mockReturnValue({ rpc: vi.fn().mockResolvedValue({ data: [], error: null }) });
    const res = await post('Bearer test-secret');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claimed: 0, ok: 0 });
  });
});
