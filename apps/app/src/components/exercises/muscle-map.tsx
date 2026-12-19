import { Check } from 'lucide-react';
import { es, type Exercise } from './catalog';

// Cada trazado describe media figura desde la línea central. Las dos vistas comparten piernas y brazos.
const outline =
  'M0 5 Q12 5 12 18 L11 25 8 30 9 37 25 44 Q38 45 38 66 L44 85 Q50 94 54 116 L60 126 59 139 55 141 49 130 47 121 37 103 31 91 24 74 21 93 24 110 Q31 142 23 166 L23 181 Q28 191 21 218 L20 229 27 240 26 244 12 244 11 235 12 226 8 204 Q5 195 9 180 L6 164 0 130Z';
const shared = {
  Neck: 'M1 36 7 30 9 39 5 46 1 45Z',
  Shoulders: 'M23 45 Q37 41 37 65 L29 61Z',
  Forearms: 'M33 90 43 87 Q50 99 53 117 L47 119 Q35 102 33 90Z',
};
const front = {
  ...shared,
  Chest: 'M1 50 Q9 44 22 46 L28 62 Q23 75 2 69Z',
  Biceps: 'M29 62 37 66 42 85 Q33 91 29 80 L26 71Z',
  Core: 'M1 71 12 73 10 105 1 117Z M14 74 24 69 20 96 23 103 12 109Z',
  Adductors: 'M1 123 12 110 8 139 6 151 1 131Z',
  Quadriceps: 'M14 109 23 105 Q30 134 23 158 L19 170 10 169 7 158Z',
  Calves: 'M10 182 Q4 190 11 209 L13 216 14 185Z',
  Tibialis: 'M16 183 22 181 Q26 191 19 220 L15 225Z',
};
const rear = {
  ...shared,
  Trapezius: 'M1 36 8 38 24 45 12 57 1 75Z',
  Back: 'M2 78 12 59 23 48 28 64 21 87 12 98Z',
  'Lower Back': 'M1 80 12 99 20 91 23 106 Q10 105 1 114Z',
  Triceps: 'M28 62 37 67 42 85 33 88 26 73Z',
  Glutes: 'M1 116 Q11 105 23 108 L26 127 Q18 138 1 131Z',
  Hamstrings: 'M2 133 Q14 139 26 130 L21 170 14 165 10 174Z',
  Calves: 'M10 179 21 173 Q28 194 18 216 L13 210 Q5 199 10 179Z',
};

export function MuscleMap({
  exercise,
  onSelect,
}: {
  exercise: Pick<Exercise, 'primaryMuscles' | 'secondaryMuscles'>;
  onSelect?: (name: string) => void;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 316 252"
      className="h-full w-full p-2"
      stroke="#14191f"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      {[front, rear].map((anatomy, i) => (
        <g key={i} transform={`translate(${i === 0 ? 81 : 235} 0)`}>
          {[-1, 1].map((side) => (
            <g key={side} transform={`scale(${side} 1)`}>
              <path d={outline} fill="#46515e" stroke="none" />
              <path d="M0 5 Q14 5 11 23 L8 30 2 34 0 34Z" stroke="none" fill="#7a8694" />
              {Object.entries(anatomy).map(([name, path]) => (
                <path
                  key={name}
                  d={path}
                  data-muscle={onSelect ? name : undefined}
                  className={onSelect ? 'cursor-pointer transition-colors hover:stroke-white' : undefined}
                  onClick={onSelect ? () => onSelect(name) : undefined}
                  fill={
                    exercise.primaryMuscles.includes(name)
                      ? '#c8f032'
                      : exercise.secondaryMuscles.includes(name)
                        ? '#74d6f7'
                        : '#737f8e'
                  }
                />
              ))}
              {i === 0 && (
                <path
                  d="M1 80 12 81 M1 89 11 89 M1 98 10 97 M12 50 22 46"
                  fill="none"
                  opacity=".6"
                  pointerEvents="none"
                />
              )}
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

export function MusclePicker({ selected, toggle }: { selected: string[]; toggle: (value: string) => void }) {
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          Tocá una o varias zonas para buscar ejercicios que las trabajen como músculo principal.
        </p>
        <div className="rounded-2xl bg-[#14191f] p-2 text-white">
          <div className="grid grid-cols-2 pt-1 text-center text-xs font-bold uppercase tracking-wider text-white/75">
            <span>Frente</span>
            <span>Dorso</span>
          </div>
          <div className="aspect-[316/252]">
            <MuscleMap exercise={{ primaryMuscles: selected, secondaryMuscles: [] }} onSelect={toggle} />
          </div>
          <p role="status" className="bg-[#14191f] px-2 pb-2 text-center text-sm font-semibold text-brand">
            {selected.length ? selected.map((key) => es.muscles[key]).join(' · ') : 'Elegí un músculo'}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Músculos principales">
        {Object.entries(es.muscles).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={selected.includes(key)}
            onClick={() => toggle(key)}
            className="flex min-h-11 items-center justify-between gap-1 rounded-xl border px-2 text-left text-sm font-semibold hover:bg-muted aria-pressed:border-transparent aria-pressed:bg-brand aria-pressed:text-brand-foreground"
          >
            {label}
            {selected.includes(key) && <Check aria-hidden className="size-4 shrink-0" />}
          </button>
        ))}
      </div>
    </div>
  );
}
