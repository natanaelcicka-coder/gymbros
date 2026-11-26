import { beforeEach, describe, expect, it, vi } from 'vitest';

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '22222222-2222-4222-8222-222222222222';
const getWorkspaces = vi.fn();
const client = { rpc: vi.fn(), storage: { from: vi.fn() } };
vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({ decryptFile: (bytes: Buffer) => bytes }));
// Sin alias @/ en vitest: los módulos reales entran por su ruta relativa.
vi.mock('@/lib/file-type', () => import('../../../../../../../lib/file-type'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces }));

const { GET } = await import('./route');
const get = (id: string) => GET(new Request('http://x'), { params: Promise.resolve({ slug: 'mi-gym', id }) });

describe('descarga del apto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getWorkspaces.mockResolvedValue({ staff: [{ slug: 'mi-gym', gym_id: GYM }] });
  });

  it('un id que no es un uuid da 404 sin consultar nada', async () => {
    expect((await get('1 or 1=1')).status).toBe(404);
    expect(getWorkspaces).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('con un uuid le pide la ruta a la RPC, que es la que valida el rol', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FORBIDDEN' } });
    expect((await get(MEMBER)).status).toBe(404);
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith('get_medical_file_path', { p_gym_id: GYM, p_member_id: MEMBER });
    expect(client.storage.from).not.toHaveBeenCalled();
  });
});
