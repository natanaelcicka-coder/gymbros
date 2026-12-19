import { cn } from '@gymbros/ui';

/** Hasta dos iniciales en mayúscula, de una persona o de un gimnasio. Array.from para no partir un emoji en dos. */
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Foto de perfil redonda, o las iniciales si no hay foto (T61). La URL ya viene firmada del servidor. */
export function Avatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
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
        <span aria-hidden>{initials(name) || '?'}</span>
      )}
    </span>
  );
}
