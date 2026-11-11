import { cn } from '@gymbros/ui';

/** Foto de perfil redonda, o las iniciales si no hay foto (T61). La URL ya viene firmada del servidor. */
export function Avatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <span
      className={cn(
        'inline-grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-sm font-semibold text-muted-foreground',
        className,
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL firmada de 10 minutos: no pasa por el optimizador
        <img src={url} alt={`Foto de ${name}`} className="size-full object-cover" />
      ) : (
        <span aria-hidden>{initials || '?'}</span>
      )}
    </span>
  );
}
