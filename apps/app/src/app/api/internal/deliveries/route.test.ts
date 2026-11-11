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

describe('worker de avisos: configuración incompleta', () => {
  it('con RESEND_API_KEY pero sin EMAIL_FROM el aviso queda skipped, no failed', async () => {
    process.env.CRON_SECRET = 'test-secret';
    process.env.RESEND_API_KEY = 're_test';
    delete process.env.EMAIL_FROM;
    const rpc = vi.fn(async (name: string) =>
      name === 'svc_claim_deliveries'
        ? { data: [{ id: 'd1', channel: 'email', user_id: 'u1', gym_member_id: null }], error: null }
        : { data: null, error: null },
    );
    createSecretClient.mockReturnValue({ rpc });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await post('Bearer test-secret')).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'skipped' }),
    );
    delete process.env.RESEND_API_KEY;
  });
});
