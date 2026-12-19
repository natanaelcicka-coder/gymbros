import Image from 'next/image';
import { useEffect, useState } from 'react';
import { Images, Pause, PersonStanding, Play, Video } from 'lucide-react';
import { Button, cn } from '@gymbros/ui';
import { demos, type Exercise, type Pack } from './catalog';
import { MuscleMap } from './muscle-map';

const modes = {
  video: { name: 'Video', Icon: Video },
  frames: { name: 'Posturas', Icon: Images },
  muscles: { name: 'Músculos', Icon: PersonStanding },
};
type Mode = keyof typeof modes;
const link = 'font-semibold underline underline-offset-2';
const background = 'bg-[radial-gradient(ellipse_at_center,#252525,#0b0b0b_75%)]';

function frameUrl(slug: string, step: number) {
  const art = demos[slug]?.gymMane;
  return art ? `/exercise-media/gymmane/${art}/${step}.svg` : `/exercise-media/${slug}/${step}.webp`;
}

export function Thumbnail({ exercise, eager }: { exercise: Exercise; eager: boolean }) {
  const demo = demos[exercise.slug];
  const [failed, setFailed] = useState(false);
  const preview =
    !failed && demo && (demo.frames ? frameUrl(exercise.slug, 0) : `/exercise-media/${exercise.slug}/cover.webp`);
  return (
    <span
      aria-hidden
      className={cn('relative block aspect-[16/10] w-full overflow-hidden', preview ? 'bg-[#090a0c]' : background)}
    >
      {preview ? (
        <Image
          unoptimized
          fill
          loading={eager ? 'eager' : 'lazy'}
          src={preview}
          alt=""
          onError={() => setFailed(true)}
          className="object-contain [mask-image:radial-gradient(ellipse,#000_58%,transparent_93%)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
        />
      ) : (
        <span className="absolute inset-2">
          <MuscleMap exercise={exercise} />
        </span>
      )}
      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/80 px-2 py-1 text-xs font-medium text-white">
        {demo?.video ? (
          <>
            <Play className="size-3 fill-brand text-brand" />
            {Math.ceil(demo.video.seconds)} s
          </>
        ) : demo?.frames ? (
          <>
            <Images className="size-3.5" /> {demo.frames === 1 ? 'Postura' : demo.frames + ' pasos'}
          </>
        ) : (
          <>
            <PersonStanding className="size-3.5" /> Mapa
          </>
        )}
      </span>
    </span>
  );
}

export function ExerciseMedia({ exercise, pack }: { exercise: Exercise; pack: Pack }) {
  const demo = demos[exercise.slug];
  const video = demo?.video;
  const count = demo?.frames;
  const views: Mode[] = [];
  if (video) views.push('video');
  if (count) views.push('frames');
  views.push('muscles');
  const [mode, setMode] = useState(views[0]!);
  const [step, setStep] = useState(0);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing || mode !== 'frames' || failed || !count) return;
    const timer = window.setInterval(() => setStep((i) => (i + 1) % count), 950);
    return () => window.clearInterval(timer);
  }, [playing, mode, failed, count]);
  const name = pack.exercises[exercise.slug]!.name;
  const base = '/exercise-media/' + exercise.slug;
  const labels = count === 3 ? ['Inicio', 'Medio', 'Final'] : count === 2 ? ['Inicio', 'Final'] : ['Postura'];
  const wger = video?.source.startsWith('https://wger.de/');
  return (
    <div className="grid min-w-0 content-start gap-3">
      {views.length > 1 && (
        <div className="flex gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Vista">
          {views.map((view) => {
            const { name: label, Icon } = modes[view];
            return (
              <button
                key={view}
                aria-pressed={view === mode}
                onClick={() => {
                  setPlaying(false);
                  setMode(view);
                  setFailed(false);
                }}
                className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-1 text-sm font-medium hover:bg-card/60 aria-pressed:bg-card aria-pressed:shadow-sm"
              >
                <Icon className="hidden size-4 sm:block" aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
      )}
      <div
        className={cn(
          'relative grid w-full place-items-center overflow-hidden rounded-2xl',
          failed || mode === 'muscles' ? 'aspect-square' : 'aspect-[16/11]',
          background,
        )}
      >
        {failed || mode === 'muscles' ? (
          <div className="absolute inset-3">
            <MuscleMap exercise={exercise} />
          </div>
        ) : mode === 'video' ? (
          <video
            key={exercise.slug}
            src={base + '/clip.mp4'}
            poster={base + '/cover.webp'}
            muted
            loop
            controls
            playsInline
            preload="metadata"
            aria-label={`Demostración de ${name}`}
            className="absolute inset-0 size-full object-contain"
            onError={() => setFailed(true)}
          />
        ) : (
          <Image
            unoptimized
            fill
            src={frameUrl(exercise.slug, step)}
            alt={`${name} · ${labels[step]}`}
            className="object-contain"
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {failed && (
        <p role="status" className="text-sm">
          No se pudo cargar la demostración. Podés consultar los músculos o{' '}
          <button onClick={() => setFailed(false)} className={link}>
            volver a intentar
          </button>
          .
        </p>
      )}
      {mode === 'frames' && !failed && (
        <>
          {labels.length > 1 && (
            <div role="group" aria-label="Elegí una postura" className="flex gap-2">
              {labels.map((label, i) => (
                <Button
                  key={label}
                  variant={step === i ? 'brand' : 'outline'}
                  className="flex-1 rounded-xl"
                  aria-pressed={step === i}
                  onClick={() => {
                    setPlaying(false);
                    setStep(i);
                  }}
                >
                  {label}
                </Button>
              ))}
              <Button
                size="icon"
                variant="secondary"
                aria-label={playing ? 'Pausar secuencia' : 'Reproducir secuencia'}
                onClick={() => setPlaying(!playing)}
              >
                {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
              </Button>
            </div>
          )}
          {demo?.gymMane ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              <a
                className={link}
                href={`https://github.com/InlitX/GymMane/blob/782a9960eac14ac7009f43ea1987556c5fada6d7/assets/art/${demo.gymMane}.txt`}
                target="_blank"
                rel="noreferrer"
              >
                Based on GymMane by InlitX
              </a>
              .{' '}
              {demo.gymMane === 'bayesian-cable-curl' ? (
                <a
                  className={link}
                  target="_blank"
                  rel="noreferrer"
                  href="https://github.com/AlexMollard/Open-Exercise-Art"
                >
                  Open Exercise Art de Alex Mollard
                </a>
              ) : (
                <>
                  <a className={link} target="_blank" rel="noreferrer" href="https://github.com/bryllim/workout-guide">
                    Workout Guide de Bryl Lim
                  </a>{' '}
                  y{' '}
                  <a className={link} target="_blank" rel="noreferrer" href="https://github.com/everkinetic/data">
                    Everkinetic
                  </a>
                </>
              )}
              . Adaptación en SVG y color de GymBrOS bajo{' '}
              <a
                className={link}
                target="_blank"
                rel="noreferrer"
                href="https://creativecommons.org/licenses/by-sa/4.0/"
              >
                CC BY-SA 4.0
              </a>
              .
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Ilustración orientativa generada con IA por{' '}
              <a
                className={link}
                href={`https://github.com/hitmanrepo/open-exercise-illustrations/tree/2786aefa4b36a08faeca8114e0d1eb0af3ef6732/images/${demo?.illustration}`}
                rel="noreferrer"
                target="_blank"
              >
                Open Exercise Illustrations
              </a>{' '}
              (CC0). Consultá la técnica con tu entrenador.
            </p>
          )}
        </>
      )}
      {mode === 'video' && video && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {wger ? (
            <>
              Video de Goulart en{' '}
              <a className={link} href={video.source} target="_blank" rel="noreferrer">
                wger
              </a>
              . Video comprimido sin audio y portada adaptada bajo{' '}
              <a
                className={link}
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noreferrer"
              >
                CC BY-SA 4.0
              </a>
              .
            </>
          ) : (
            <>
              Video de{' '}
              <a
                className={link}
                href={`https://github.com/namnq/workout-free-videos/blob/723c84faac2cb6e09c3d3efda4e2b64753c3bd29/media/video/${video.source}.mp4`}
                rel="noreferrer"
                target="_blank"
              >
                Workout Free Videos
              </a>{' '}
              (CC0).
            </>
          )}
        </p>
      )}
      <dl className="grid gap-2 rounded-2xl bg-[#0b0b0b] px-4 py-3 text-sm text-white">
        {[
          { label: 'Principales', keys: exercise.primaryMuscles, color: 'bg-brand' },
          { label: 'Secundarios', keys: exercise.secondaryMuscles, color: 'bg-[#ff5c34]' },
        ].map(
          ({ label, keys, color }) =>
            keys.length > 0 && (
              <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4">
                <dt className="inline-flex items-center gap-2 text-xs text-white/85">
                  <span className={cn('size-2.5 rounded-full', color)} />
                  {label}
                </dt>
                <dd lang={pack.locale} dir="auto" className="font-medium">
                  {keys.map((key) => pack.muscles[key]).join(', ')}
                </dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
