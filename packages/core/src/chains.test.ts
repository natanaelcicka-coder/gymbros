import { describe, expect, it } from 'vitest';
import {
  chainReportRangeSchema,
  chainStaffAccessSchema,
  createChainSchema,
  inviteChainStaffSchema,
  inviteGymToChainSchema,
  requestMemberTransferSchema,
  resolveChainGymInviteSchema,
} from './schemas/chains';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('esquemas de cadenas', () => {
  it('el nombre de la cadena va de 1 a 80 caracteres', () => {
    expect(createChainSchema.parse({ gymId: A, name: '  Iron Fit ' }).name).toBe('Iron Fit');
    expect(createChainSchema.safeParse({ gymId: A, name: '   ' }).success).toBe(false);
    expect(createChainSchema.safeParse({ gymId: A, name: 'x'.repeat(81) }).success).toBe(false);
  });

  it('el @usuario se manda sin arroba y en minúsculas', () => {
    expect(inviteGymToChainSchema.parse({ chainId: A, slug: ' @Iron-Fit ' }).slug).toBe('iron-fit');
    expect(inviteGymToChainSchema.safeParse({ chainId: A, slug: '@-mal' }).success).toBe(false);
    expect(inviteGymToChainSchema.safeParse({ chainId: A, slug: 'con espacio' }).success).toBe(false);
  });

  it('aceptar una invitación exige elegir qué se comparte; rechazar, no', () => {
    expect(resolveChainGymInviteSchema.safeParse({ inviteId: A, accept: true }).success).toBe(false);
    expect(resolveChainGymInviteSchema.safeParse({ inviteId: A, accept: true, shareLevel: 'members' }).success).toBe(
      true,
    );
    expect(resolveChainGymInviteSchema.safeParse({ inviteId: A, accept: false }).success).toBe(true);
    expect(resolveChainGymInviteSchema.safeParse({ inviteId: A, accept: true, shareLevel: 'todo' }).success).toBe(
      false,
    );
  });

  it('con acceso por sede hay que elegir al menos un gimnasio', () => {
    const base = { chainId: A, email: 'ana@gym.com', role: 'supervisor' };
    expect(inviteChainStaffSchema.safeParse({ ...base, allGyms: false, gymIds: [] }).success).toBe(false);
    expect(inviteChainStaffSchema.safeParse({ ...base, allGyms: false, gymIds: [B] }).success).toBe(true);
    expect(inviteChainStaffSchema.safeParse({ ...base, allGyms: true }).success).toBe(true);
    // El titular no se invita: es quien crea la cadena.
    expect(inviteChainStaffSchema.safeParse({ ...base, role: 'holder', allGyms: true }).success).toBe(false);
    expect(chainStaffAccessSchema.safeParse({ chainId: A, userId: B, role: 'owner', allGyms: false }).success).toBe(
      false,
    );
  });

  it('el período del consolidado va de 1 día a 366', () => {
    const ok = (from: string, to: string) => chainReportRangeSchema.safeParse({ chainId: A, from, to }).success;
    expect(ok('2027-01-01', '2027-01-31')).toBe(true);
    expect(ok('2027-01-01', '2028-01-02')).toBe(true);
    expect(ok('2027-01-01', '2028-01-03')).toBe(false);
    expect(ok('2027-02-01', '2027-01-31')).toBe(false);
    expect(ok('2027-02-30', '2027-03-01')).toBe(false);
  });

  it('no se transfiere un socio al mismo gimnasio', () => {
    const t = { fromGymId: A, memberId: B, staffDeclared: false };
    expect(requestMemberTransferSchema.safeParse({ ...t, toGymId: A }).success).toBe(false);
    expect(requestMemberTransferSchema.safeParse({ ...t, toGymId: B }).success).toBe(true);
  });
});
