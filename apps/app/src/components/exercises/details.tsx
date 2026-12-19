import { useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { groups, type Exercise, type Pack } from './catalog';
import { ExerciseMedia } from './exercise-media';

const parts: Record<string, string> = {
  Adductors: 'upper legs',
  Back: 'back',
  Biceps: 'upper arms',
  Calves: 'lower legs',
  Chest: 'chest',
  Core: 'waist',
  Forearms: 'lower arms',
  Glutes: 'upper legs',
  Hamstrings: 'upper legs',
  'Lower Back': 'back',
  Neck: 'neck',
  Quadriceps: 'upper legs',
  Shoulders: 'shoulders',
  Tibialis: 'lower legs',
  Trapezius: 'back',
  Triceps: 'upper arms',
};
const credit =
  'Datos de MoveKit (https://movekit.com), adaptados por GymBrOS bajo CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).';
function DataSheet({ exercise: e }: { exercise: Exercise }) {
  const [format, setFormat] = useState('JSON');
  const [copied, setCopied] = useState('');
  const primary = e.primaryMuscles[0]!;
  const compatible = {
    id: e.id,
    name: e.name.toLowerCase(),
    bodyPart: e.movementPattern.includes('Cardio') ? 'cardio' : parts[primary],
    target: primary.toLowerCase(),
    equipment: e.equipment[0]!.toLowerCase(),
    secondaryMuscles: e.secondaryMuscles.map((s) => s.toLowerCase()),
    movekitSlug: e.slug,
    met: e.met,
    mechanic: e.mechanic,
    forceType: e.forceType,
    isUnilateral: e.isUnilateral,
  };
  const code =
    format === 'TypeScript'
      ? `// ${credit}\nexport const exercise = ${JSON.stringify(e, null, 2)} as const;`
      : JSON.stringify({ ...(format === 'JSON' ? e : compatible), attribution: credit }, null, 2);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('Copiado');
    } catch {
      setCopied('Seleccioná el texto para copiarlo.');
    }
  }
  return (
    <details className="min-w-0 border-t text-sm">
      <summary className="cursor-pointer py-3 font-semibold">Datos técnicos</summary>
      <p className="mb-3 text-muted-foreground">
        ID {e.id} · {e.met.toLocaleString('es-AR')} MET · Duración de referencia de MoveKit de{' '}
        {e.durationSeconds.toLocaleString('es-AR')} s
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Formato de datos"
          className="min-h-11 min-w-0 flex-1 rounded-lg border bg-card px-2"
          value={format}
          onChange={(event) => {
            setFormat(event.target.value);
            setCopied('');
          }}
        >
          <option>JSON</option>
          <option>ExerciseDB</option>
          <option>TypeScript</option>
        </select>
        <Button variant="outline" onClick={copy}>
          {copied === 'Copiado' ? <Check aria-hidden /> : <Copy aria-hidden />} Copiar
        </Button>
      </div>
      <p role="status" className="text-xs">
        {copied}
      </p>
      <pre tabIndex={0} className="mt-2 max-h-52 overflow-auto rounded-lg bg-muted p-3 text-xs">
        {code}
      </pre>
    </details>
  );
}

export function CatalogCredit() {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      Datos de{' '}
      <a className="underline" href="https://movekit.com" rel="noreferrer" target="_blank">
        MoveKit
      </a>{' '}
      adaptados por GymBrOS bajo{' '}
      <a className="underline" href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer" target="_blank">
        CC BY 4.0
      </a>
      .
    </p>
  );
}

export function ExerciseDetails({ exercise: e, pack }: { exercise: Exercise; pack: Pack }) {
  const text = pack.exercises[e.slug]!;
  const info = [
    ['Nivel', pack.difficulties[e.difficulty]],
    ['Equipo', e.equipment.map((key) => pack.equipment[key]).join(', ')],
    ['Movimiento', e.movementPattern.map((key) => pack.movementPatterns[key]).join(', ')],
    ['Implementos', e.implementsNeeded],
    ['Mecánica', e.mechanic && groups.mechanic.options[e.mechanic as keyof typeof groups.mechanic.options]],
    ['Acción', groups.forceType.options[e.forceType as keyof typeof groups.forceType.options]],
    ['Trabajo', e.isUnilateral ? 'Unilateral' : 'Bilateral'],
  ];
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <ExerciseMedia exercise={e} pack={pack} />
      <div className="grid min-w-0 content-start gap-4">
        {text.description && (
          <p lang={pack.locale} dir="auto" className="text-[15px] leading-relaxed">
            {text.description}
          </p>
        )}
        <dl className="divide-y text-sm">
          {info.map(
            ([label, value]) =>
              value != null && (
                <div key={label} className="flex justify-between gap-5 py-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right font-semibold" dir="auto">
                    {value}
                  </dd>
                </div>
              ),
          )}
        </dl>
        {text.aliases.length > 0 && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            <span className="mb-1 block font-semibold text-foreground">También se conoce como</span>
            <bdi lang={pack.locale}>{text.aliases.join(' · ')}</bdi>
          </p>
        )}
        <DataSheet exercise={e} />
        <a
          className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-highlight underline-offset-4 hover:underline"
          href={e.url}
          target="_blank"
          rel="noreferrer"
        >
          Ver en MoveKit <ArrowUpRight aria-hidden className="size-4" />
        </a>
        <CatalogCredit />
      </div>
    </div>
  );
}
