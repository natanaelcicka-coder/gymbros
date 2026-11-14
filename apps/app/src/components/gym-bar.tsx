import { Check } from 'lucide-react';
import { cn } from '@gymbros/ui';
import { setActiveGym } from '@/server/actions/active-gym';

type BarGym = { gym_id: string; gym_name: string; logo_url: string | null };

function GymLogo({ gym, className }: { gym: BarGym; className: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted font-bold text-foreground',
        className,
      )}
    >
      {gym.logo_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- logo público y chico
        <img src={gym.logo_url} alt="" className="size-full object-cover" />
      ) : (
        gym.gym_name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

/**
 * Barra fija con el gimnasio activo: con varios gimnasios, que nunca se muestre el carnet equivocado.
 * `prominent` (carnet) la pinta con el color de la marca y el nombre bien grande, para la recepción.
 * `next` es a dónde vuelve después de cambiar de gimnasio.
 */
export function GymBar({
  gyms,
  active,
  next,
  prominent = false,
}: {
  gyms: BarGym[];
  active: BarGym;
  next: string;
  prominent?: boolean;
}) {
  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b pt-[env(safe-area-inset-top)]',
        prominent ? 'bg-brand text-brand-foreground' : 'bg-background/95 backdrop-blur',
      )}
    >
      {/* En escritorio, alineada con el menú de arriba y el contenido. */}
      <div
        className={cn(
          'mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 sm:gap-3 md:px-6',
          prominent ? 'min-h-16' : 'min-h-14',
        )}
      >
        <GymLogo gym={active} className={prominent ? 'size-10 text-lg sm:size-12' : 'size-9'} />
        <p className="grid min-w-0 flex-1">
          <span
            className={cn('text-xs', prominent ? 'font-semibold uppercase tracking-wider' : 'text-muted-foreground')}
          >
            {prominent ? 'Socio de' : 'Estás en'}
          </span>
          {/* Dos renglones antes de cortar: "Fuerza Centro" y "Fuerza Norte" tienen que distinguirse. */}
          <span
            className={cn(
              'line-clamp-2 break-words font-bold leading-tight',
              prominent ? 'text-xl sm:text-3xl' : 'text-lg sm:text-xl',
            )}
          >
            {active.gym_name}
          </span>
        </p>
        {gyms.length > 1 && (
          // key: al cambiar de gimnasio el menú se vuelve a montar cerrado.
          <details key={active.gym_id} className="shrink-0">
            <summary
              className={cn(
                'flex min-h-11 cursor-pointer list-none items-center rounded-full border px-3 text-sm sm:px-4 font-semibold [&::-webkit-details-marker]:hidden',
                prominent ? 'border-brand-foreground/40 hover:bg-brand-foreground/10' : 'bg-background hover:bg-accent',
              )}
            >
              Cambiar<span className="sr-only"> de gimnasio</span>
            </summary>
            <nav
              aria-label="Tus gimnasios"
              // El header sticky es el contenedor: el menú cae justo debajo, aunque el nombre ocupe dos renglones.
              className="absolute inset-x-0 top-full border-b bg-background text-foreground shadow-lg"
            >
              <ul className="mx-auto grid w-full max-w-md gap-1 p-3">
                {gyms.map((gym) => {
                  const current = gym.gym_id === active.gym_id;
                  return (
                    <li key={gym.gym_id}>
                      <form action={setActiveGym}>
                        <input type="hidden" name="gymId" value={gym.gym_id} />
                        <input type="hidden" name="next" value={next} />
                        <button
                          type="submit"
                          aria-current={current ? 'true' : undefined}
                          className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-accent aria-[current=true]:bg-accent"
                        >
                          <GymLogo gym={gym} className="size-8 text-sm" />
                          <span className="min-w-0 flex-1 break-words font-medium">{gym.gym_name}</span>
                          {current && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                              <Check aria-hidden className="size-4" />
                              Activo
                            </span>
                          )}
                        </button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </details>
        )}
      </div>
    </header>
  );
}
