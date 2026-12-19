import { Check } from 'lucide-react';
import { useState } from 'react';
import { es, type Exercise } from './catalog';

// Contornos en los píxeles del original. El eje central de cada figura permite reflejar la misma zona al otro lado.
const front = {
  Neck: 'M296 128 Q309 149 333 155 L332 215 Q319 193 278 175 Q298 169 296 128Z',
  Shoulders: 'M239 211 Q205 204 177 223 Q145 249 151 308 Q166 303 187 299 Q202 290 220 252 Q231 230 253 218Z',
  Chest: 'M328 224 Q302 210 262 216 Q237 227 217 277 Q211 307 251 326 Q276 339 313 322 Q333 316 332 288Z',
  Biceps: 'M211 295 Q187 298 161 314 Q133 344 134 391 Q135 413 156 425 Q181 418 199 381 Q217 346 211 295Z',
  Forearms:
    'M128 394 Q100 423 94 449 Q87 499 66 565 Q85 559 110 577 Q125 544 158 495 Q177 462 180 422 Q144 442 128 394Z',
  Core: 'M219 315 Q251 348 316 325 L333 319 L333 515 Q308 516 278 509 Q265 486 244 476 C232 456 251 434 238 396 Q216 352 219 315Z',
  Adductors: 'M251 559 Q280 597 322 624 L332 641 Q326 678 303 747 Q278 683 253 631Z',
  Quadriceps:
    'M224 556 Q188 643 204 729 Q211 781 227 805 Q243 776 257 797 Q271 832 291 823 Q305 784 301 751 Q280 679 253 638 Q243 589 243 560Z',
  Calves: 'M277 870 C255 918 247 977 260 1031 L269 1001 Q292 974 288 930Z',
  Tibialis: 'M220 856 Q190 897 195 966 L210 1097 L230 1094 Q254 989 247 907 Q236 869 220 856Z',
};
const rear = {
  Neck: 'M878 111 Q891 128 916 128 L916 166 Q893 165 875 161Z',
  Trapezius: 'M874 165 Q856 181 815 204 Q837 213 844 233 C850 278 886 321 917 344 L917 170 Q893 166 874 165Z',
  Shoulders: 'M814 210 C770 207 733 244 739 301 Q762 284 788 276 L819 249 L839 231 Q833 219 814 210Z',
  Triceps: 'M783 280 Q747 285 729 331 Q718 365 719 400 L751 434 Q767 418 791 374 C805 340 791 308 783 280Z',
  Forearms:
    'M715 404 Q684 438 679 489 L659 578 Q681 572 702 586 Q717 535 744 500 Q763 464 764 427 L751 441 Q730 423 715 404Z',
  Back: 'M786 279 Q811 255 839 237 C848 282 879 324 915 353 L910 379 Q875 397 842 435 L825 421 Q829 409 803 363 Q798 319 786 279Z',
  'Lower Back': 'M916 387 Q871 410 845 442 L826 430 Q817 458 830 493 Q874 487 916 496Z',
  Glutes: 'M816 526 Q854 510 900 517 Q916 542 917 604 Q909 644 855 640 Q802 641 789 612 Q799 566 816 526Z',
  Hamstrings:
    'M790 623 Q826 657 911 643 C889 712 903 810 868 862 Q852 836 834 834 L807 845 Q796 791 787 726 Q780 669 790 623Z',
  Calves:
    'M803 858 Q820 837 849 849 Q863 853 869 895 C886 955 871 966 856 991 Q839 1003 825 975 Q813 998 789 983 C771 958 784 902 803 858Z',
};
const views = [
  { center: 335, paths: front },
  { center: 920, paths: rear },
];

export function MuscleMap({
  exercise,
  onSelect,
  onPreview,
  preview,
}: {
  exercise: Pick<Exercise, 'primaryMuscles' | 'secondaryMuscles'>;
  onSelect?: (name: string) => void;
  preview?: string;
  onPreview?: (name?: string) => void;
}) {
  return (
    <svg aria-hidden viewBox="0 0 1254 1254" className="isolate h-full w-full" strokeLinejoin="round">
      <image href="/brand/muscle-map.webp" width="1254" height="1254" pointerEvents="none" />
      {views.map(({ center, paths }) =>
        Object.entries(paths).map(([name, path]) => {
          const primary = exercise.primaryMuscles.includes(name);
          const secondary = exercise.secondaryMuscles.includes(name);
          if (!onSelect && !primary && !secondary) return null;
          const color = primary ? 'var(--brand)' : secondary ? '#ff5c34' : preview === name ? '#fff' : 'transparent';
          return (
            <g
              key={center + name}
              onClick={onSelect ? () => onSelect(name) : undefined}
              onPointerEnter={
                onPreview &&
                ((e) => {
                  if (e.pointerType === 'mouse') onPreview(name);
                })
              }
              onPointerLeave={onPreview && (() => onPreview())}
              className={onSelect ? 'cursor-pointer touch-manipulation' : ''}
            >
              {[false, true].map((mirror) => (
                <path
                  key={Number(mirror)}
                  d={path}
                  transform={mirror ? `translate(${2 * center} 0) scale(-1 1)` : undefined}
                  data-muscle={onSelect ? name : undefined}
                  fill={color}
                  fillOpacity={primary || secondary ? 0.84 : 0.28}
                  stroke={color}
                  strokeWidth={4}
                  className="mix-blend-hard-light motion-safe:transition-colors"
                />
              ))}
            </g>
          );
        }),
      )}
    </svg>
  );
}

export function MusclePicker({ selected, toggle }: { selected: string[]; toggle: (value: string) => void }) {
  const [preview, setPreview] = useState<string>();
  const selection =
    selected.length > 3 ? `${selected.length} zonas elegidas` : selected.map((key) => es.muscles[key]).join(' · ');
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="rounded-3xl bg-[#0b0b0b] px-2 text-white">
        <div className="grid grid-cols-2 py-3 text-center text-[11px] font-bold uppercase tracking-widest text-white/80">
          <span>Frente</span>
          <span>Dorso</span>
        </div>
        <div className="aspect-square bg-[radial-gradient(ellipse_at_center,#272727,transparent_70%)]">
          <MuscleMap
            exercise={{ primaryMuscles: selected, secondaryMuscles: [] }}
            onSelect={toggle}
            onPreview={setPreview}
            preview={preview}
          />
        </div>
        <p role="status" className="mx-3 border-t border-white/15 py-3 text-center text-sm font-semibold text-brand">
          {selection || (preview ? es.muscles[preview] : 'Tocá una zona del cuerpo')}
        </p>
      </div>
      <div className="grid gap-3">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Elegí uno o varios músculos para ver los ejercicios que los trabajan como zona principal.
        </p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Músculos principales">
          {Object.entries(es.muscles).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={selected.includes(key)}
              data-previewed={preview === key || undefined}
              onClick={() => toggle(key)}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setPreview(key);
              }}
              onPointerLeave={() => setPreview(undefined)}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) setPreview(key);
              }}
              onBlur={() => setPreview(undefined)}
              className="flex min-h-11 items-center justify-between gap-1 rounded-xl border px-2 text-left text-sm font-semibold data-previewed:border-current aria-pressed:border-transparent aria-pressed:bg-brand aria-pressed:text-brand-foreground md:px-3"
            >
              {label}
              {selected.includes(key) && <Check aria-hidden className="size-4 shrink-0" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
