import type { Theme } from '@gymbros/core';
import { Button } from '@gymbros/ui';
import { setThemeAction } from '@/server/actions/theme';

const OPTIONS: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Automático' },
];

/** Tres botones submit: funciona sin JS. `current` lo lee el servidor de la cookie (getTheme). */
export function ThemeSelect({ current }: { current: Theme }) {
  return (
    <form action={setThemeAction}>
      <fieldset>
        <legend className="text-sm font-medium">Tema</legend>
        <p className="text-xs text-muted-foreground">Automático usa el modo de tu celular.</p>
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-full bg-muted p-1">
          {OPTIONS.map((option) => {
            const active = current === option.value;
            return (
              <Button
                key={option.value}
                type="submit"
                name="theme"
                value={option.value}
                aria-pressed={active}
                variant={active ? 'brand' : 'ghost'}
                // La elegida se nota por la pastilla rellena y el peso, no solo por el color.
                className={active ? 'rounded-full font-semibold' : 'rounded-full text-muted-foreground'}
              >
                {option.label}
              </Button>
            );
          })}
        </div>
      </fieldset>
    </form>
  );
}
