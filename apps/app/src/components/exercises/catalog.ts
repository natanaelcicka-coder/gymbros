import exercises from './data/exercises.json';
import media from './data/media.json';
import spanish from './data/i18n/es.json';
import languages from './data/languages.json';

export type Exercise = (typeof exercises)[number];
type Labels = Record<string, string>;
export type Pack = {
  locale: string;
  rtl: boolean;
  exercises: Record<string, { name: string; aliases: string[]; description?: string }>;
  muscles: Labels;
  equipment: Labels;
  movementPatterns: Labels;
  difficulties: Labels;
};
export type Media = {
  video?: { source: string; seconds: number };
  frames?: number;
  illustration?: string;
  gymMane?: string;
};
export const demos: Record<string, Media> = media;
export const es: Pack = spanish;
export { exercises, languages };

export async function loadLanguage(locale: string): Promise<Pack> {
  if (locale === 'es') return es;
  if (locale === 'en') {
    const original = (labels: Labels) => Object.fromEntries(Object.keys(labels).map((key) => [key, key]));
    return {
      locale,
      rtl: false,
      exercises: Object.fromEntries(exercises.map((e) => [e.slug, e])),
      muscles: original(es.muscles),
      equipment: original(es.equipment),
      movementPatterns: original(es.movementPatterns),
      difficulties: { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' },
    };
  }
  if (!languages.some((l) => l.locale === locale)) throw new Error('Idioma desconocido');
  return (await import(`./data/i18n/${locale}.json`)).default;
}

export const groups = {
  difficulty: {
    name: 'Nivel',
    options: { beginner: 'Principiante', intermediate: 'Intermedio', advanced: 'Avanzado' },
  },
  primaryMuscles: { name: 'Músculo principal', options: es.muscles },
  equipment: { name: 'Equipo', options: es.equipment },
  movementPattern: { name: 'Movimiento', options: es.movementPatterns },
  mechanic: { name: 'Mecánica', options: { compound: 'Compuesto', isolation: 'Aislado' } },
  forceType: {
    name: 'Acción',
    options: { push: 'Empuje', pull: 'Tracción', static: 'Estática', hinge: 'Bisagra', other: 'Otra' },
  },
  side: { name: 'Lado', options: { one: 'Unilateral', both: 'Bilateral' } },
  media: { name: 'Demostración', options: { video: 'Con video', frames: 'Con ilustraciones' } },
};
export type Group = keyof typeof groups;
export type Filters = Partial<Record<Group, string[]>>;
export const groupKeys = Object.keys(groups) as Group[];
export const sorts = { featured: 'Destacados', az: 'De A a Z', za: 'De Z a A', duration: 'Duración de referencia' };
export type Sort = keyof typeof sorts;

const featured = [
  'barbell-bench-press',
  'barbell-squat',
  'pull-ups',
  'barbell-overhead-press',
  'dumbbell-single-arm-row',
  'barbell-curl',
  'lat-pulldown',
  'dumbbell-bench-press',
  'barbell-incline-bench-press',
  'bodyweight-squat',
  'dumbbell-lateral-raise',
  'seated-leg-curl',
  'push-up',
  'glute-bridge',
  'arnold-press',
  'dumbbell-incline-bench-press',
  'lying-leg-curl',
  'machine-assisted-pull-up',
  'floor-press',
  'machine-leg-press',
  'dead-bug',
  'barbell-romanian-deadlift',
  'barbell-deadlift',
  'dumbbell-goblet-squat',
];

function rank(slug: string) {
  const position = featured.indexOf(slug);
  if (position >= 0) return position;
  return featured.length + (demos[slug]?.video ? 0 : demos[slug] ? 1 : 2);
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/]/g, ' ');
}

export function indexCatalog(pack: Pack) {
  return exercises.map((e) => {
    const text = pack.exercises[e.slug]!;
    const keywords = [
      e.name,
      e.slug,
      ...e.aliases,
      ...e.primaryMuscles,
      ...e.secondaryMuscles,
      ...e.equipment,
      ...e.movementPattern,
    ];
    for (const lang of new Set([es, pack])) {
      const entry = lang.exercises[e.slug]!;
      keywords.push(
        entry.name,
        ...entry.aliases,
        ...[...e.primaryMuscles, ...e.secondaryMuscles].map((key) => lang.muscles[key]!),
        ...e.equipment.map((key) => lang.equipment[key]!),
        ...e.movementPattern.map((key) => lang.movementPatterns[key]!),
        lang.difficulties[e.difficulty]!,
      );
    }
    return { e, text, search: normalize(keywords.join(' ')), order: rank(e.slug) };
  });
}

function matches(e: Exercise, key: Group, value: string) {
  switch (key) {
    case 'side':
      return e.isUnilateral === (value === 'one');
    case 'media':
      return value === 'video' ? !!demos[e.slug]?.video : !!demos[e.slug]?.frames;
    case 'mechanic':
    case 'forceType':
    case 'difficulty':
      return e[key] === value;
    default:
      return e[key].includes(value);
  }
}

export function browse(
  index: ReturnType<typeof indexCatalog>,
  query: string,
  filters: Filters,
  sort: Sort,
  locale: string,
) {
  const words = normalize(query).trim().split(/\s+/);
  const selected = groupKeys.filter((key) => filters[key]?.length);
  const results = index.filter(
    ({ e, search }) =>
      words.every((word) => (word.startsWith('#') ? word.slice(1) === e.id : word === e.id || search.includes(word))) &&
      selected.every((key) => filters[key]!.some((value) => matches(e, key, value))),
  );
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return results.sort((a, b) => {
    if (sort === 'featured' && a.order !== b.order) return a.order - b.order;
    if (sort === 'duration' && a.e.durationSeconds !== b.e.durationSeconds)
      return a.e.durationSeconds - b.e.durationSeconds;
    return collator.compare(a.text.name, b.text.name) * (sort === 'za' ? -1 : 1);
  });
}

export function toggleFilter(filters: Filters, group: Group, value: string): Filters {
  const previous = filters[group] ?? [];
  return { ...filters, [group]: previous.includes(value) ? previous.filter((v) => v !== value) : [...previous, value] };
}
