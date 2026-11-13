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

// El código queda en inglés (es el de la base); la Admin lo muestra en español.
export const FEATURE_LABELS: Record<(typeof FEATURES)[number], string> = {
  members: 'Socios',
  memberships: 'Planes de socios',
  payments_registry: 'Registro de pagos',
  checkin_qr: 'Check-in con QR',
  medical_clearance: 'Apto físico',
  reports: 'Reportes',
  csv_export: 'Exportar CSV',
  member_import: 'Importar socios',
  weekly_summary: 'Resumen semanal',
  multi_branch: 'Sedes adicionales',
};
