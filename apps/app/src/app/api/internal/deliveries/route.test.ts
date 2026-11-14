import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createSecretClient = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({ decryptField: vi.fn() }));
vi.mock('@/server/privileged/supabase-secret', () => ({ createSecretClient }));
const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureMessage, flush: vi.fn() }));
const sendEmail = vi.fn();
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendEmail };
  },
}));
const sendNotification = vi.fn();
vi.mock('web-push', () => ({
  sendNotification,
  WebPushError: class extends Error {
    constructor(public statusCode: number) {
      super('webpush');
    }
  },
}));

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
  it('en producción sin EMAIL_FROM responde 500 sin reclamar el lote y avisa a Sentry una sola vez', async () => {
    process.env.CRON_SECRET = 'test-secret';
    process.env.VERCEL_ENV = 'production';
    process.env.RESEND_API_KEY = 're_test';
    process.env.EMAIL_FROM = '';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
    createSecretClient.mockClear();
    try {
      for (let i = 0; i < 2; i++) {
        const res = await post('Bearer test-secret');
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'misconfigured' });
      }
      // Los avisos quedan pendientes: nadie tocó la base.
      expect(createSecretClient).not.toHaveBeenCalled();
      expect(captureMessage).toHaveBeenCalledTimes(1);
      // Va el nombre de la variable que falta y ningún valor.
      expect(captureMessage.mock.calls[0]![0]).toBe('deliveries: falta configuración (EMAIL_FROM)');
    } finally {
      for (const name of [
        'VERCEL_ENV',
        'RESEND_API_KEY',
        'EMAIL_FROM',
        'VAPID_PRIVATE_KEY',
        'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
        'VAPID_SUBJECT',
      ])
        delete process.env[name];
    }
  });

  it('fuera de producción, con RESEND_API_KEY pero sin EMAIL_FROM el aviso queda skipped, no failed', async () => {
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

// La pausa de 1 s entre tandas no hace falta en los tests.
const skipPauses = () =>
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn();
    return 0;
  }) as unknown as typeof setTimeout);

describe('worker de avisos: push', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'test-secret';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
  });

  // En afterEach: si falla un expect, el setTimeout falso no se filtra a los tests siguientes.
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it('una suscripción vieja que falla con 500 no tumba el aviso que llegó al otro teléfono', async () => {
    const rpc = vi.fn(async (name: string) =>
      name === 'svc_claim_deliveries'
        ? { data: [{ id: 'd1', channel: 'push', user_id: 'u1', gym_member_id: null }], error: null }
        : { data: null, error: null },
    );
    const subs = [
      { id: 's1', endpoint: 'https://fcm.googleapis.com/a', p256dh: 'k', auth_secret: 'a' },
      { id: 's2', endpoint: 'https://fcm.googleapis.com/b', p256dh: 'k', auth_secret: 'a' },
    ];
    const from = vi.fn((table: string) => ({
      select: () => ({
        eq: () =>
          table === 'push_subscriptions'
            ? Promise.resolve({ data: subs, error: null })
            : { maybeSingle: () => Promise.resolve({ data: null, error: null }) },
      }),
    }));
    createSecretClient.mockReturnValue({ rpc, from });
    const { WebPushError } = await import('web-push');
    sendNotification
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new (WebPushError as unknown as new (code: number) => Error)(500));
    skipPauses();

    const res = await post('Bearer test-secret');
    expect(await res.json()).toEqual({ claimed: 1, ok: 1 });
    expect(sendNotification).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'sent' }),
    );
  });
});

describe('worker de avisos: una lectura que falla', () => {
  const env = {
    CRON_SECRET: 'test-secret',
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'GymBrOS <avisos@example.com>',
    VAPID_PRIVATE_KEY: 'priv',
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
    VAPID_SUBJECT: 'mailto:test@example.com',
  };
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(process.env, env);
    skipPauses();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of Object.keys(env)) delete process.env[name];
  });

  const down = { data: null, error: { code: 'PGRST002' } };
  // Cliente falso: cada tabla devuelve lo que diga `reads` (o "sin filas") sea cual sea la cadena de filtros.
  const run = async (
    delivery: object,
    reads: Record<string, unknown>,
    authResult: unknown = { data: { user: null }, error: null },
  ) => {
    const rpc = vi.fn(async (name: string) =>
      name === 'svc_claim_deliveries'
        ? { data: [{ id: 'd1', ...delivery }], error: null }
        : { data: null, error: null },
    );
    const from = (table: string) => {
      const result = Promise.resolve(reads[table] ?? { data: null, error: null });
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => result, then: result.then.bind(result) };
      return chain;
    };
    createSecretClient.mockReturnValue({ rpc, from, auth: { admin: { getUserById: async () => authResult } } });
    expect((await post('Bearer test-secret')).status).toBe(200);
    return rpc;
  };
  const email = { channel: 'email', user_id: 'u1', gym_id: 'g1', gym_member_id: null };

  it.each([
    ['las preferencias', email, { notification_preferences: down }, undefined, 'prefs: PGRST002'],
    ['el email de la cuenta', email, {}, { data: { user: null }, error: { status: 503 } }, 'auth: 503'],
    [
      'el email de la ficha',
      { ...email, user_id: null, gym_member_id: 'm1' },
      { gym_members: down },
      undefined,
      'member: PGRST002',
    ],
    [
      'las suscripciones push',
      { ...email, channel: 'push' },
      { push_subscriptions: down },
      undefined,
      'subs: PGRST002',
    ],
  ])(
    'si no se pueden leer %s el aviso queda failed (se reintenta), no skipped',
    async (_what, delivery, reads, authResult, code) => {
      const rpc = await run(delivery, reads, authResult);
      expect(rpc).toHaveBeenCalledWith('svc_complete_delivery', { p_id: 'd1', p_status: 'failed', p_error: code });
      expect(sendNotification).not.toHaveBeenCalled();
    },
  );

  it('con los emails apagados el aviso de llave de acceso sale igual; otra plantilla queda skipped', async () => {
    const off = { notification_preferences: { data: { email_enabled: false, push_enabled: false }, error: null } };
    const account = { data: { user: { email: 'socio@example.com' } }, error: null };
    sendEmail.mockResolvedValue({ data: { id: 'r1' }, error: null });

    const rpc = await run({ ...email, template: 'passkey_added.v1', payload: {} }, off, account);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'sent' }),
    );

    sendEmail.mockClear();
    const other = await run({ ...email, template: 'invoice_due.v1', payload: {} }, off, account);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'skipped' }),
    );
  });

  it('si la cuenta ya no existe (404) el aviso queda skipped: reintentar no sirve', async () => {
    const rpc = await run(email, {}, { data: { user: null }, error: { status: 404, code: 'user_not_found' } });
    expect(rpc).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'skipped' }),
    );
  });
});

describe('worker de avisos: varios lotes', () => {
  it('si el primer lote vino lleno reclama otro en la misma corrida', async () => {
    process.env.CRON_SECRET = 'test-secret';
    delete process.env.RESEND_API_KEY; // email sin clave: skipped, rápido
    const full = Array.from({ length: 50 }, (_, i) => ({
      id: `d${i}`,
      channel: 'email',
      user_id: 'u1',
      gym_member_id: null,
    }));
    let claims = 0;
    const rpc = vi.fn(async (name: string) =>
      name === 'svc_claim_deliveries' ? { data: claims++ === 0 ? full : [], error: null } : { data: null, error: null },
    );
    createSecretClient.mockReturnValue({ rpc });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    skipPauses();

    const res = await post('Bearer test-secret');
    expect(await res.json()).toEqual({ claimed: 50, ok: 50 });
    expect(rpc.mock.calls.filter(([n]) => n === 'svc_claim_deliveries')).toHaveLength(2);
    expect(rpc.mock.calls.filter(([n]) => n === 'svc_complete_delivery')).toHaveLength(50);
  });
});
