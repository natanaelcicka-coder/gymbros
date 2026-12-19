import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER = '11111111-1111-4111-8111-111111111111';
const OLD = `${USER}/22222222-2222-4222-8222-222222222222.jpg`;
const upload = vi.fn();
const remove = vi.fn();
const list = vi.fn();
const getClaims = vi.fn();
const maybeSingle = vi.fn();
const client = {
  auth: { getClaims },
  storage: { from: () => ({ upload, remove, list }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  rpc: vi.fn(),
};
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// Sin alias @/ en vitest: los módulos reales entran por su ruta relativa.
vi.mock('@/lib/jpeg', () => import('../../lib/jpeg'));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));

const { removeAvatarAction, uploadAvatarAction } = await import('./avatar');

// JPEG mínimo como el que sale del canvas: JFIF + SOF de 512×512, sin metadatos.
// prettier-ignore
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0xff, 0xc0, 0, 8, 8, 2, 0, 2, 0, 3, 0xff, 0xda, 0, 2, 0xff, 0xd9,
]);

function form(content: BlobPart = JPEG) {
  const data = new FormData();
  data.set('photo', new File([content], 'foto.jpg', { type: 'image/jpeg' }));
  return data;
}

describe('foto de perfil', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClaims.mockResolvedValue({ data: { claims: { sub: USER } } });
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ data: [{ name: 'x' }], error: null });
  });

  it('guarda la foto en la carpeta de quien tiene la sesión y borra la anterior', async () => {
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    expect(await uploadAvatarAction({}, form())).toEqual({ ok: 'Foto guardada.' });
    const path = upload.mock.calls[0]![0] as string;
    expect(path).toMatch(new RegExp(`^${USER}/[0-9a-f-]{36}\\.jpg$`));
    expect(client.rpc).toHaveBeenCalledWith('set_my_avatar', { p_path: path });
    expect(remove).toHaveBeenCalledExactlyOnceWith([OLD]);
  });

  // Al revés que el apto: una foto suelta cuenta para el tope de 3 de la carpeta, así que se borra siempre.
  it.each([
    ['la RPC rechaza', { code: 'P0001', message: 'RATE_LIMITED' }],
    ['la respuesta se perdió (corte de red)', { code: '', message: 'TypeError: fetch failed' }],
  ])('si %s, borra la foto recién subida', async (_caso, error) => {
    client.rpc.mockResolvedValue({ data: null, error });
    expect((await uploadAvatarAction({}, form())).error).toBeTruthy();
    expect(remove).toHaveBeenCalledExactlyOnceWith([upload.mock.calls[0]![0]]);
  });

  it('con la carpeta llena por cortes anteriores, borra las fotos sueltas y vuelve a subir', async () => {
    const STRAY = `${USER}/33333333-3333-4333-8333-333333333333.jpg`;
    upload.mockResolvedValueOnce({ error: { message: 'STORAGE_FOLDER_FULL' } });
    list.mockResolvedValue({ data: [{ name: OLD.slice(37) }, { name: STRAY.slice(37) }], error: null });
    maybeSingle.mockResolvedValue({ data: { avatar_path: OLD }, error: null });
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    expect(await uploadAvatarAction({}, form())).toEqual({ ok: 'Foto guardada.' });
    expect(remove).toHaveBeenNthCalledWith(1, [STRAY]); // la foto actual no se toca
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('si no sabe cuál es la foto actual, no borra nada', async () => {
    upload.mockResolvedValue({ error: { message: 'STORAGE_FOLDER_FULL' } });
    list.mockResolvedValue({ data: [{ name: OLD.slice(37) }], error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'fetch failed' } });
    expect((await uploadAvatarAction({}, form())).error).toBe('No pudimos guardar la foto. Probá de nuevo.');
    expect(remove).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('sin sesión o con algo que no es un JPEG, no sube nada', async () => {
    expect((await uploadAvatarAction({}, form('%PDF-1.7\n'))).error).toBe(
      'La foto tiene que ser una imagen. Probá con otra.',
    );
    getClaims.mockResolvedValue({ data: null });
    expect((await uploadAvatarAction({}, form())).error).toBe('Iniciá sesión de nuevo.');
    expect(upload).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('quitar la foto borra el archivo que devuelve la RPC', async () => {
    client.rpc.mockResolvedValue({ data: OLD, error: null });
    expect(await removeAvatarAction({})).toEqual({ ok: 'Foto quitada.' });
    expect(client.rpc).toHaveBeenCalledWith('clear_my_avatar');
    expect(remove).toHaveBeenCalledExactlyOnceWith([OLD]);
  });
});
