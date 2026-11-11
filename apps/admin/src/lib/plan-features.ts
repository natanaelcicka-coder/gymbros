// Fuera de plans.ts: un archivo 'use server' solo puede exportar funciones async.
export const FEATURES = [
  'members',
  'memberships',
  'payments_registry',
  'checkin_qr',
  'medical_clearance',
  'reports',
  'csv_export',
  'member_import',
  'weekly_summary',
  'multi_branch',
] as const;
