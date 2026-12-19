import { beforeEach, describe, expect, it, vi } from 'vitest';

const upload = vi.fn();
// La sesión del usuario solo llama a RPC: el archivo lo sube el servidor (uploadMedicalFile).
let checkResult: { error: unknown };
let recordResult: { error: unknown };
const rpc = vi.fn(async (name: string) => (name === 'check_medical_upload' ? checkResult : recordResult));
const client = { rpc };
const removeOrphanMedicalFile = vi.fn();
const getGymPlan = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@gymbros/crypto', () => ({ encryptFile: (bytes: Buffer) => Buffer.concat([Buffer.from('GBF1'), bytes]) }));
// Sin alias @/ en vitest: los módulos reales entran por su ruta relativa.
vi.mock('@/lib/file-type', () => import('../../lib/file-type'));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/gym-plan', () => import('../../lib/gym-plan'));
vi.mock('@/server/gym-plan', () => ({ getGymPlan }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/server/privileged/medical-storage', () => ({ removeOrphanMedicalFile, uploadMedicalFile: upload }));

const { recordMedicalAction } = await import('./medical');

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '22222222-2222-4222-8222-222222222222';
const recorded = () => rpc.mock.calls.some(([name]) => name === 'record_medical_clearance');

function form(withFile: boolean) {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('memberId', MEMBER);
  data.set('expiresOn', '2027-01-01');
  if (withFile) data.set('file', new File(['%PDF-1.7\n'], 'apto.pdf'));
  return data;
}

describe('recordMedicalAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkResult = { error: null };
    recordResult = { error: null };
    upload.mockResolvedValue({ error: null });
    getGymPlan.mockResolvedValue({ features: { medical_clearance: { enabled: true } } });
  });

  it('si el plan no incluye el apto, no sube nada ni llama a la RPC', async () => {
    getGymPlan.mockResolvedValue({ features: { medical_clearance: { enabled: false } } });
    const state = await recordMedicalAction({}, form(true));
    expect(state.error).toMatch(/no está en el plan del gimnasio/);
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sube con el cliente secreto solo después de que la base confirma el permiso, y sube cifrado', async () => {
    expect(await recordMedicalAction({}, form(true))).toEqual({ ok: true });
    expect(rpc).toHaveBeenNthCalledWith(1, 'check_medical_upload', { p_gym_id: GYM, p_member_id: MEMBER });
    const [path, bytes] = upload.mock.calls[0]! as [string, Buffer];
    expect(path).toMatch(new RegExp(`^${GYM}/${MEMBER}/[0-9a-f-]{36}\\.bin$`));
    expect(bytes.subarray(0, 4).toString()).toBe('GBF1');
  });

  it('sin permiso (o socio de otro gimnasio) no sube nada ni registra', async () => {
    checkResult = { error: { code: 'P0001', message: 'FORBIDDEN' } };
    expect((await recordMedicalAction({}, form(true))).error).toBe('No tenés permiso para hacer esto.');
    expect(upload).not.toHaveBeenCalled();
    expect(recorded()).toBe(false);
  });

  it('si Storage rechaza la subida, no registra el apto; con el tope diario del gimnasio lo dice', async () => {
    upload.mockResolvedValue({ error: { message: 'STORAGE_FOLDER_FULL' } });
    expect((await recordMedicalAction({}, form(true))).error).toBe('No pudimos guardar el archivo. Probá de nuevo.');
    upload.mockResolvedValue({ error: { message: 'RATE_LIMITED' } });
    expect((await recordMedicalAction({}, form(true))).error).toMatch(/Probá más tarde/);
    expect(recorded()).toBe(false);
  });

  it('si la RPC falla después de subir, borra el archivo recién subido', async () => {
    recordResult = { error: { code: 'P0001', message: 'FORBIDDEN' } };
    const state = await recordMedicalAction({}, form(true));
    expect(state.error).toBe('No tenés permiso para hacer esto.');
    const path = upload.mock.calls[0]![0] as string;
    expect(path.startsWith(`${GYM}/${MEMBER}/`)).toBe(true);
    expect(removeOrphanMedicalFile).toHaveBeenCalledExactlyOnceWith(path);
  });

  it('si la respuesta de la RPC se perdió (corte de red), no borra: la base pudo haber guardado', async () => {
    recordResult = { error: { code: '', message: 'TypeError: fetch failed' } };
    expect((await recordMedicalAction({}, form(true))).error).toBeTruthy();
    expect(removeOrphanMedicalFile).not.toHaveBeenCalled();
  });

  it('sin archivo o con la RPC bien, no borra nada', async () => {
    recordResult = { error: { code: 'P0001', message: 'FORBIDDEN' } };
    await recordMedicalAction({}, form(false));
    expect(rpc).not.toHaveBeenCalledWith('check_medical_upload', expect.anything());
    recordResult = { error: null };
    expect(await recordMedicalAction({}, form(true))).toEqual({ ok: true });
    expect(removeOrphanMedicalFile).not.toHaveBeenCalled();
  });
});
