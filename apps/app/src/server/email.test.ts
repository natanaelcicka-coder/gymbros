import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

const { sendTemplateEmail } = await import('./email');

const mail = () =>
  sendTemplateEmail(
    'cash_alert.v1',
    { gym_name: 'Gimnasio Norte', slug: 'gimnasio-norte', staff: 'Ana' },
    'a@example.com',
  );

describe('sendTemplateEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_API_KEY = 're_test';
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.RESEND_API_KEY;
  });

  it('sin RESEND_API_KEY no manda nada', async () => {
    delete process.env.RESEND_API_KEY;
    expect(await mail()).toEqual({ sent: false });
    expect(send).not.toHaveBeenCalled();
  });

  it('si Resend acepta, sent: true; si rechaza, sent: false', async () => {
    send.mockResolvedValueOnce({ data: { id: 'msg_1' }, error: null });
    expect(await mail()).toEqual({ sent: true });
    send.mockResolvedValueOnce({ data: null, error: { name: 'validation_error' } });
    expect(await mail()).toEqual({ sent: false });
  });

  it('si Resend no responde, a los 10 s corta con sent: false en vez de dejar la acción colgada', async () => {
    vi.useFakeTimers();
    send.mockReturnValue(new Promise(() => {}));
    const pending = mail();
    await vi.advanceTimersByTimeAsync(9_999);
    let done = false;
    void pending.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ sent: false });
  });
});
