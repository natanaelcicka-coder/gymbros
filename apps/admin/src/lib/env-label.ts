// Cartel de ambiente de la Admin: sin la variable de Vercel solo `next dev` es local, así producción nunca muestra cartel.
// process.env.X va literal (sin desestructurar) para que Next lo incruste también en los componentes cliente.
export function envLabel(): 'STAGING' | 'LOCAL' | null {
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview') return 'STAGING';
  return process.env.NODE_ENV === 'development' ? 'LOCAL' : null;
}
