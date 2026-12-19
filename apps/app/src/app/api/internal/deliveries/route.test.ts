import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createSecretClient = vi.fn();
vi.mock('server-only', () => ({}));
const decryptField = vi.fn();
const assertKeyRing = vi.fn();
class CryptoConfigError extends Error {}
vi.mock('@gymbros/crypto', () => ({
  decryptField,
  assertKeyRing,
  CryptoConfigError,
  readStaffText: (v: unknown) => v,
}));
// Sin config de vitest el alias @/ no resuelve: se apunta al módulo real.
vi.mock('@/server/notice-payload', () => import('../../../../server/notice-payload'));
vi.mock('@/server/privileged/supabase-secret', () => ({ createSecretClient }));
const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureMessage, flush: vi.fn() }));
const sendNotification = vi.fn();
vi.mock('web-push', () => ({
  sendNotification,
  WebPushError: class extends Error {
    constructor(public statusCode: number) {
      super('webpush');
    }
  },
}));
const resendSend = vi.fn();
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: resendSend };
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

  it('en producción con las llaves de cifrado mal cargadas responde 500 sin reclamar el lote ni citar el error', async () => {
    const env = {
      CRON_SECRET: 'test-secret',
      VERCEL_ENV: 'production',
      RESEND_API_KEY: 're_test',
      EMAIL_FROM: 'GymBrOS <avisos@example.com>',
      VAPID_PRIVATE_KEY: 'priv',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
      VAPID_SUBJECT: 'mailto:test@example.com',
    };
    Object.assign(process.env, env);
    createSecretClient.mockClear();
    captureMessage.mockClear();
    assertKeyRing.mockImplementationOnce(() => {
      throw new CryptoConfigError('crypto: clave inválida "k1"');
    });
    // Otra hora: el tope de un aviso por hora no tapa este.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60 * 60 * 1000);
    try {
      const res = await post('Bearer test-secret');
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'misconfigured' });
      expect(createSecretClient).not.toHaveBeenCalled();
      expect(captureMessage).toHaveBeenCalledWith('deliveries: llaves de cifrado mal configuradas', expect.anything());
    } finally {
      vi.restoreAllMocks();
      for (const name of Object.keys(env)) if (name !== 'CRON_SECRET') delete process.env[name];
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
        : { data: name === 'svc_delivery_allowed', error: null },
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
        : { data: name === 'svc_delivery_allowed', error: null },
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

  it('si la cuenta ya no existe (404) el aviso queda skipped: reintentar no sirve', async () => {
    const rpc = await run(email, {}, { data: { user: null }, error: { status: 404, code: 'user_not_found' } });
    expect(rpc).toHaveBeenCalledWith(
      'svc_complete_delivery',
      expect.objectContaining({ p_id: 'd1', p_status: 'skipped' }),
    );
  });
});

describe('worker de avisos: email con Resend', () => {
  const env = { CRON_SECRET: 'test-secret', RESEND_API_KEY: 're_test', EMAIL_FROM: 'GymBrOS <avisos@example.com>' };
  // Acá skipPauses no sirve: dispararía también el corte de 10 s y Resend perdería siempre la carrera.
  // Solo corren al instante los timers de `fires` ms (por defecto la pausa de 1 s); los demás no corren nunca.
  const timers = (...fires: number[]) =>
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (fires.includes(ms!)) fn();
      return 0;
    }) as unknown as typeof setTimeout);
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(process.env, env);
    timers(1000);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of Object.keys(env)) delete process.env[name];
  });

  // Cada reclamo devuelve el lote que le toca; la cuenta existe y no apagó el email. `tables`: lo que devuelve cada tabla.
  const worker = (batches: object[][], tables: Record<string, unknown> = {}, allowed = true) => {
    let claims = 0;
    const rpc = vi.fn(async (...[name]: [string, { p_status?: string }?]) =>
      name === 'svc_claim_deliveries'
        ? { data: batches[claims++] ?? [], error: null }
        : { data: name === 'svc_delivery_allowed' && allowed, error: null },
    );
    const from = (table: string) => {
      const result = Promise.resolve({ data: tables[table] ?? null, error: null });
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => result, then: result.then.bind(result) };
      return chain;
    };
    const getUserById = async () => ({ data: { user: { email: 'socio@example.com' } }, error: null });
    createSecretClient.mockReturnValue({ rpc, from, auth: { admin: { getUserById } } });
    return rpc;
  };
  const email = {
    channel: 'email',
    user_id: 'u1',
    gym_id: 'g1',
    gym_member_id: null,
    template: 'cash_alert.v1',
    payload: { gym_name: 'Gimnasio Norte', slug: 'gimnasio-norte', staff: 'Ana' },
  };
  const emails = (n: number) => Array.from({ length: n }, (_, i) => ({ ...email, id: `d${i}` }));

  it('omite el informe si el dueño perdió el permiso después del reclamo', async () => {
    const rpc = worker([emails(1)], {}, false);
    await post('Bearer test-secret');
    expect(resendSend).not.toHaveBeenCalled();
    expect(completed(rpc, 'skipped')).toHaveLength(1);
  });
  let clock = Date.now();
  const completed = (rpc: ReturnType<typeof worker>, status: string) =>
    rpc.mock.calls.filter(([n, args]) => n === 'svc_complete_delivery' && args?.p_status === status);

  it('manda al email de la cuenta, con idempotencyKey delivery-<id>, y guarda el id que devuelve Resend', async () => {
    resendSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    const rpc = worker([emails(1)]);

    expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 1, ok: 1 });
    expect(resendSend).toHaveBeenCalledTimes(1);
    expect(resendSend).toHaveBeenCalledWith(
      expect.objectContaining({ from: env.EMAIL_FROM, to: 'socio@example.com', subject: expect.any(String) }),
      // La misma clave en cada reintento: si el aviso se reclama dos veces, Resend no manda dos emails.
      { idempotencyKey: 'delivery-d0' },
    );
    expect(rpc).toHaveBeenCalledWith('svc_complete_delivery', {
      p_id: 'd0',
      p_status: 'sent',
      p_provider_message_id: 'msg_1',
    });
  });

  it('a un socio sin cuenta le manda al email de la ficha, descifrado en el servidor', async () => {
    resendSend.mockResolvedValue({ data: { id: 'msg_2' }, error: null });
    decryptField.mockReturnValue('ficha@example.com');
    const rpc = worker([[{ ...email, id: 'd0', user_id: null, gym_member_id: 'm1' }]], {
      gym_members: { email_encrypted: 'v1:cifrado' },
    });

    expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 1, ok: 1 });
    expect(decryptField).toHaveBeenCalledWith('v1:cifrado', 'email');
    expect(resendSend.mock.calls[0]![0]).toMatchObject({ to: 'ficha@example.com' });
    expect(completed(rpc, 'sent')).toHaveLength(1);
  });

  it('si Resend no responde, corta a los 10 s y el aviso queda failed (se reintenta)', async () => {
    const timeouts = timers(1000, 10_000);
    resendSend.mockReturnValue(new Promise(() => {})); // colgado para siempre
    const rpc = worker([emails(1)]);

    expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 1, ok: 0 });
    expect(timeouts.mock.calls.some(([, ms]) => ms === 10_000)).toBe(true);
    expect(rpc).toHaveBeenCalledWith('svc_complete_delivery', {
      p_id: 'd0',
      p_status: 'failed',
      p_error: 'resend: timeout',
    });
  });

  it.each([
    { name: 'invalid_api_key' },
    { name: 'missing_api_key' },
    { name: 'restricted_api_key' },
    { name: 'daily_quota_exceeded' },
    { name: 'monthly_quota_exceeded' },
    // Así responde hoy Resend a una clave inválida, suspendida o a un dominio sin verificar.
    { name: 'validation_error', statusCode: 401, message: 'API key is invalid' },
    { name: 'validation_error', statusCode: 400, message: 'API key is invalid' },
    { name: 'suspended_api_key', statusCode: 403, message: 'This API key is suspended' },
  ])(
    'si Resend rechaza por la cuenta ($name $statusCode) los emails quedan deferred, se avisa una vez por hora y la corrida sigue',
    async (error) => {
      const { name } = error;
      // Dos horas después del último aviso a Sentry de otro test: el tope de uno por hora no lo tapa.
      clock += 2 * 60 * 60 * 1000;
      vi.spyOn(Date, 'now').mockReturnValue(clock);
      resendSend.mockResolvedValue({ data: null, error });
      const rpc = worker([emails(50), emails(50)]);

      const res = await post('Bearer test-secret');
      expect(await res.json()).toEqual({ claimed: 100, ok: 0 });
      // Solo la primera tanda llegó a Resend; el resto se postergó sin llamar.
      expect(resendSend).toHaveBeenCalledTimes(5);
      expect(completed(rpc, 'deferred')).toHaveLength(100);
      expect(completed(rpc, 'failed')).toHaveLength(0);
      expect(rpc).toHaveBeenCalledWith('svc_complete_delivery', {
        p_id: 'd49',
        p_status: 'deferred',
        p_error: `resend: ${name}`,
      });
      // Los postergados quedan trabados en la base: la corrida sigue reclamando lotes (y sus push) hasta vaciar la cola.
      expect(rpc.mock.calls.filter(([n]) => n === 'svc_claim_deliveries')).toHaveLength(3);

      await post('Bearer test-secret'); // la corrida del minuto siguiente no vuelve a avisar
      expect(captureMessage).toHaveBeenCalledTimes(1);
      expect(captureMessage.mock.calls[0]![0]).toBe(
        `deliveries: Resend rechaza los emails por la cuenta (resend: ${name})`,
      );
    },
  );

  it('el aviso de configuración incompleta no tapa el de Resend en la misma hora', async () => {
    clock += 2 * 60 * 60 * 1000;
    vi.spyOn(Date, 'now').mockReturnValue(clock);
    const rpc = worker([emails(1)]);
    process.env.VERCEL_ENV = 'production'; // faltan las claves VAPID
    try {
      expect((await post('Bearer test-secret')).status).toBe(500);
    } finally {
      delete process.env.VERCEL_ENV;
    }
    resendSend.mockResolvedValue({ data: null, error: { name: 'daily_quota_exceeded' } });
    await post('Bearer test-secret');
    expect(completed(rpc, 'deferred')).toHaveLength(1);
    expect(captureMessage.mock.calls.map(([m]) => m)).toEqual([
      expect.stringContaining('falta configuración'),
      'deliveries: Resend rechaza los emails por la cuenta (resend: daily_quota_exceeded)',
    ]);
  });

  it('con la cuenta de Resend rechazando, el push del mismo lote sale igual', async () => {
    process.env.VAPID_PRIVATE_KEY = 'priv';
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
    resendSend.mockResolvedValue({ data: null, error: { name: 'daily_quota_exceeded' } });
    const rpc = worker(
      [[...emails(6), { id: 'p1', channel: 'push', user_id: 'u1', gym_id: 'g1', gym_member_id: null }]],
      { push_subscriptions: [{ id: 's1', endpoint: 'https://fcm.googleapis.com/a', p256dh: 'k', auth_secret: 'a' }] },
    );
    sendNotification.mockResolvedValue({});
    try {
      expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 7, ok: 1 });
      expect(completed(rpc, 'deferred')).toHaveLength(6);
      expect(rpc).toHaveBeenCalledWith(
        'svc_complete_delivery',
        expect.objectContaining({ p_id: 'p1', p_status: 'sent' }),
      );
    } finally {
      for (const name of ['VAPID_PRIVATE_KEY', 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_SUBJECT'])
        delete process.env[name];
    }
  });

  it('un validation_error 400 de un campo es un fallo del aviso (failed), no de la cuenta', async () => {
    resendSend.mockResolvedValue({
      data: null,
      error: { name: 'validation_error', statusCode: 400, message: 'Invalid `to` field.' },
    });
    const rpc = worker([emails(1)]);

    expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 1, ok: 0 });
    expect(completed(rpc, 'failed')).toHaveLength(1);
    expect(completed(rpc, 'deferred')).toHaveLength(0);
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('el rate limit pasajero sigue gastando un intento (failed) y no corta la corrida', async () => {
    resendSend.mockResolvedValue({ data: null, error: { name: 'rate_limit_exceeded' } });
    const rpc = worker([emails(50), emails(1)]);

    expect(await (await post('Bearer test-secret')).json()).toEqual({ claimed: 51, ok: 0 });
    expect(resendSend).toHaveBeenCalledTimes(51);
    expect(completed(rpc, 'failed')).toHaveLength(51);
    expect(rpc).toHaveBeenCalledWith('svc_complete_delivery', {
      p_id: 'd0',
      p_status: 'failed',
      p_error: 'resend: rate_limit_exceeded',
    });
    expect(captureMessage).not.toHaveBeenCalled();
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
