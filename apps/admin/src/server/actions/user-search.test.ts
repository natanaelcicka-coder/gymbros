import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@gymbros/crypto', () => ({
  blindIndex: vi.fn(),
  normalizePhone: vi.fn(),
  rethrowConfigError: vi.fn(),
  decryptField: (value: string) => `claro:${value}`,
}));
vi.mock('@/server/guard', () => ({ requirePlatformStaff: async () => ({ supabase: { rpc } }) }));

const { searchUserAction } = await import('./user-search');

const search = () => {
  const data = new FormData();
  data.set('q', 'persona@example.com');
  return searchUserAction({}, data);
};
const found = { user_id: '11111111-1111-4111-8111-111111111111', staff: [], memberships: [] };
const answer = (notes: { data: unknown; error: unknown }) =>
  rpc.mockImplementation(async (name: string) => (name === 'admin_search_user' ? { data: found, error: null } : notes));

describe('searchUserAction: notas de soporte', () => {
  beforeEach(() => vi.clearAllMocks());

  it('trae las notas descifradas', async () => {
    answer({ data: [{ id: 'n1', body_encrypted: 'v1:x', created_at: '2026-11-01', author_name: 'Ana' }], error: null });
    const state = await search();
    expect(state.notes).toEqual([{ id: 'n1', body: 'claro:v1:x', created_at: '2026-11-01', author_name: 'Ana' }]);
    expect(state.notesFailed).toBe(false);
  });

  it('si las notas no se pueden leer lo avisa: no es lo mismo que "no hay notas"', async () => {
    answer({ data: null, error: { code: 'PGRST002' } });
    const state = await search();
    expect(state.found).toEqual(found);
    expect(state.notes).toEqual([]);
    expect(state.notesFailed).toBe(true);
  });
});
