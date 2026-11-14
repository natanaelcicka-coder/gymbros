import { envLabel } from '@/lib/env-label';

/** Franja de ambiente (staging o local), con texto además de color. En producción no renderiza nada. */
export function EnvBanner({ className = '' }: { className?: string }) {
  const label = envLabel();
  if (!label) return null;
  return (
    // Mismo par que el aviso de Estado: blanco sobre el warning claro, negro sobre el ámbar del tema oscuro (AA en los dos).
    <p
      className={`bg-warning px-4 py-1.5 text-center text-xs font-bold tracking-wide text-white dark:text-black ${className}`}
    >
      {`${label} · entorno de prueba`}
    </p>
  );
}
