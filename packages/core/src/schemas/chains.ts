import { z } from 'zod';

// Cadenas y franquicias: un esquema por formulario, con las mismas reglas que las RPC de 20261203000001.
export const CHAIN_SHARE_LEVELS = ['members', 'members_money'] as const;
export const CHAIN_STAFF_ROLES = ['owner', 'supervisor'] as const;

const chainName = z.string().trim().min(1).max(80);
// "@Iron-Fit" o "iron-fit": la RPC recibe el @usuario sin arroba y en minúsculas.
const gymHandle = z
  .string()
  .trim()
  .transform((v) => v.replace(/^@/, '').toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/));

export const createChainSchema = z.object({ gymId: z.uuid(), name: chainName });
export const renameChainSchema = z.object({ chainId: z.uuid(), name: chainName });
export const chainIdSchema = z.object({ chainId: z.uuid() });
export const chainGymSchema = z.object({ chainId: z.uuid(), gymId: z.uuid() });
export const leaveChainSchema = z.object({ gymId: z.uuid() });
export const inviteGymToChainSchema = z.object({ chainId: z.uuid(), slug: gymHandle });

export const resolveChainGymInviteSchema = z
  .object({ inviteId: z.uuid(), accept: z.boolean(), shareLevel: z.enum(CHAIN_SHARE_LEVELS).optional() })
  .refine((v) => !v.accept || v.shareLevel !== undefined, { path: ['shareLevel'] });

export const chainShareLevelSchema = z.object({ gymId: z.uuid(), shareLevel: z.enum(CHAIN_SHARE_LEVELS) });

// Acceso por sede: sin "todos los gimnasios" hay que elegir al menos uno.
const access = {
  role: z.enum(CHAIN_STAFF_ROLES),
  allGyms: z.boolean(),
  gymIds: z.array(z.uuid()).max(200).default([]),
};
const someGym = (v: { allGyms: boolean; gymIds: string[] }) => v.allGyms || v.gymIds.length > 0;

export const inviteChainStaffSchema = z
  .object({ chainId: z.uuid(), email: z.string().trim().max(254), ...access })
  .refine(someGym, { path: ['gymIds'] });

export const chainStaffAccessSchema = z
  .object({ chainId: z.uuid(), userId: z.uuid(), ...access })
  .refine(someGym, { path: ['gymIds'] });

export const revokeChainStaffSchema = z.object({ chainId: z.uuid(), userId: z.uuid() });
// Anular una invitación pendiente (de persona o de gimnasio).
export const chainInviteIdSchema = z.object({ inviteId: z.uuid() });

// Mismo tope que la RPC: hasta 366 días entre las dos fechas.
export const chainReportRangeSchema = z
  .object({ chainId: z.uuid(), from: z.iso.date(), to: z.iso.date() })
  .refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, {
    path: ['to'],
  });

export const requestMemberTransferSchema = z
  .object({ fromGymId: z.uuid(), memberId: z.uuid(), toGymId: z.uuid(), staffDeclared: z.boolean() })
  .refine((v) => v.fromGymId !== v.toGymId, { path: ['toGymId'] });

export const resolveMemberTransferSchema = z.object({ transferId: z.uuid(), accept: z.boolean() });
export const cancelMemberTransferSchema = z.object({ transferId: z.uuid() });
