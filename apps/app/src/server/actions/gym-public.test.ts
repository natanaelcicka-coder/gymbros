import { beforeEach, describe, expect, it, vi } from 'vitest';

const upload = vi.fn();
const remove = vi.fn();
const client = { storage: { from: () => ({ upload, remove }) }, rpc: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
// Sin alias @/ en vitest: los módulos reales entran por su ruta relativa.
vi.mock('@/lib/jpeg', () => import('../../lib/jpeg'));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));

const { removeLogoAction, uploadLogoAction } = await import('./gym-public');

const GYM = '11111111-1111-4111-8111-111111111111';
const OLD = `${GYM}/22222222-2222-4222-8222-222222222222.jpg`;
// JPEG mínimo como el que sale del canvas: JFIF + SOF de 512×512, sin metadatos.
// prettier-ignore
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0xff, 0xc0, 0, 8, 8, 2, 0, 2, 0, 3, 0xff, 0xda, 0, 2, 0xff, 0xd9,
]);

function form(withLogo: boolean) {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('slug', 'mi-gym');
  if (withLogo) data.set('logo', new File([JPEG], 'logo.jpg', { type: 'image/jpeg' }));
  return data;
}

describe('logo del gimnasio', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  beforeEach(() => {
    vi.clearAllMocks();
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ data: [{ name: 'x' }], error: null });
  });

  it('guarda el logo nuevo en la carpeta del gimnasio y borra el anterior', async () => {
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    expect(await uploadLogoAction({}, form(true))).toEqual({ ok: 'Logo guardado.' });
    const path = upload.mock.calls[0]![0] as string;
    expect(path).toMatch(new RegExp(`^${GYM}/[0-9a-f-]{36}\\.jpg$`));
    expect(client.rpc).toHaveBeenCalledWith('set_gym_logo', { p_gym_id: GYM, p_path: path });
    expect(remove).toHaveBeenCalledExactlyOnceWith([OLD]);
    expect(logged).not.toHaveBeenCalled();
  });

  it('si Storage no borró el anterior (0 archivos, sin error), lo registra y el guardado sigue', async () => {
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    remove.mockResolvedValue({ data: [], error: null });
    expect(await uploadLogoAction({}, form(true))).toEqual({ ok: 'Logo guardado.' });
    expect(logged).toHaveBeenCalledExactlyOnceWith('gym-logos: no se pudo borrar el logo', OLD);
  });

  it('si la RPC falla, borra el logo recién subido', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FORBIDDEN' } });
    expect((await uploadLogoAction({}, form(true))).error).toBe('No tenés permiso para hacer esto.');
    expect(remove).toHaveBeenCalledExactlyOnceWith([upload.mock.calls[0]![0]]);
  });

  it('sin imagen o con algo que no es un JPEG, no sube nada', async () => {
    expect((await uploadLogoAction({}, form(false))).error).toBe('Elegí una imagen.');
    const data = form(false);
    data.set('logo', new File(['%PDF-1.7\n'], 'logo.jpg'));
    expect((await uploadLogoAction({}, data)).error).toBe('El logo tiene que ser una imagen.');
    expect(upload).not.toHaveBeenCalled();
  });

  it('quitar el logo borra el archivo, y si Storage falla igual queda quitado', async () => {
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    remove.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await removeLogoAction({}, form(false))).toEqual({ ok: 'Logo quitado.' });
    expect(client.rpc).toHaveBeenCalledWith('set_gym_logo', { p_gym_id: GYM, p_path: null });
    expect(remove).toHaveBeenCalledExactlyOnceWith([OLD]);
    expect(logged).toHaveBeenCalledExactlyOnceWith('gym-logos: no se pudo borrar el logo', OLD);
  });
});
