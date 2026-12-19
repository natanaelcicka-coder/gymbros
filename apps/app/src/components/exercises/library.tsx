'use client';

import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Dumbbell,
  Images,
  Languages,
  Plus,
  PersonStanding,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button, Input } from '@gymbros/ui';
import {
  browse,
  demos,
  es,
  exercises,
  groupKeys,
  groups,
  indexCatalog,
  languages,
  loadLanguage,
  sorts,
  toggleFilter,
  type Exercise,
  type Filters,
  type Group,
  type Sort,
} from './catalog';
import { CatalogCredit, ExerciseDetails } from './details';
import { Thumbnail } from './exercise-media';
import { MusclePicker } from './muscle-map';
import { Modal } from './modal';
import { Workout } from './workout';

const batch = 24;
const chip =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border bg-card px-3 text-sm font-medium hover:bg-accent aria-pressed:border-transparent aria-pressed:bg-brand aria-pressed:text-brand-foreground';
const count = (n: number) => (n === 1 ? '1 ejercicio' : n + ' ejercicios');
const optionName = (key: Group, value: string) => (groups[key].options as Record<string, string>)[value];
const videoCount = Object.values(demos).filter((d) => d.video).length;
const frameCount = Object.values(demos).filter((d) => d.frames).length;

export function ExerciseLibrary() {
  const [pack, setPack] = useState(es);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('featured');
  const [filters, setFilters] = useState<Filters>({});
  const [limit, setLimit] = useState(batch);
  const [active, setActive] = useState<Exercise | null>(null);
  const [session, setSession] = useState<Exercise[]>([]);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const indexed = useMemo(() => indexCatalog(pack), [pack]);
  const results = useMemo(
    () => browse(indexed, query, filters, sort, pack.locale),
    [indexed, query, filters, sort, pack.locale],
  );
  const selected = groupKeys.flatMap((key) => (filters[key] ?? []).map((value) => ({ key, value })));

  async function changeLanguage(locale: string) {
    setLoading(true);
    setError(false);
    try {
      setPack(await loadLanguage(locale));
      setLimit(batch);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  function toggle(key: Group, value: string) {
    setFilters((current) => toggleFilter(current, key, value));
    setLimit(batch);
  }
  function choose(exercise: Exercise) {
    if (session.includes(exercise)) setSessionOpen(true);
    else setSession([...session, exercise]);
  }
  function clear() {
    setFilters({});
    setQuery('');
    setLimit(batch);
  }
  return (
    <div className="grid min-w-0 grid-cols-1 content-start gap-5 pb-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-highlight">
            <Dumbbell aria-hidden className="size-4" /> Biblioteca
          </span>
          <h1 className="text-3xl font-black tracking-tight md:text-4xl">Ejercicios</h1>
        </div>
        <label className="relative inline-flex items-center">
          <Languages className="pointer-events-none absolute left-3 size-4" aria-hidden />
          <select
            aria-label="Idioma de las fichas"
            value={pack.locale}
            disabled={loading}
            onChange={(e) => void changeLanguage(e.target.value)}
            className="min-h-11 w-36 appearance-none truncate rounded-xl border bg-card pl-9 pr-7 text-sm font-medium sm:w-44"
          >
            {languages.map((l) => (
              <option key={l.locale} value={l.locale}>
                {l.nativeName}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 size-4" />
        </label>
      </header>
      <div className="sticky top-0 z-10 -my-2 flex flex-wrap items-center gap-2 bg-background py-2 lg:max-w-lg">
        <Button
          variant={filters.primaryMuscles?.length ? 'secondary' : 'outline'}
          className="flex-1 rounded-xl"
          onClick={() => setMapOpen(true)}
          aria-haspopup="dialog"
        >
          <PersonStanding aria-hidden />
          Mapa muscular
        </Button>
        <Workout selected={session} update={setSession} pack={pack} open={sessionOpen} onOpen={setSessionOpen} />
      </div>
      {loading && <p role="status">Cargando idioma…</p>}
      {error && <p role="alert">No se pudo cambiar el idioma. Probá de nuevo.</p>}
      <div className="grid gap-3">
        <div className="flex gap-2">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search aria-hidden className="absolute left-3.5 size-5 text-muted-foreground" />
            <Input
              ref={search}
              type="text"
              inputMode="search"
              autoComplete="off"
              aria-label="Buscar ejercicios"
              placeholder="Buscá ejercicios"
              className="h-12 rounded-2xl bg-card pl-11 pr-9 max-md:h-12"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(batch);
              }}
            />
            {query && (
              <Button
                size="icon"
                variant="ghost"
                className="absolute right-1 rounded-full"
                aria-label="Borrar búsqueda"
                onClick={() => {
                  setQuery('');
                  setLimit(batch);
                  search.current?.focus();
                }}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
          <Button
            variant="brand"
            aria-haspopup="dialog"
            onClick={() => setFilterOpen(true)}
            className="h-12 rounded-2xl font-semibold max-md:h-12"
          >
            <SlidersHorizontal aria-hidden />
            Filtros{selected.length > 0 && ` (${selected.length})`}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            aria-pressed={!!filters.media?.includes('video')}
            className={chip}
            onClick={() => toggle('media', 'video')}
          >
            <Play aria-hidden className="size-3.5" /> Videos{' '}
            <span className="text-xs tabular-nums">({videoCount})</span>
          </button>
          <button
            aria-pressed={!!filters.media?.includes('frames')}
            className={chip}
            onClick={() => toggle('media', 'frames')}
          >
            <Images aria-hidden className="size-4" /> Ilustraciones{' '}
            <span className="text-xs tabular-nums">({frameCount})</span>
          </button>
          {selected
            .filter((f) => f.key !== 'media')
            .map(({ key, value }) => (
              <button key={key + value} className={chip} aria-pressed onClick={() => toggle(key, value)}>
                {optionName(key, value)} <X aria-hidden className="size-4" />
              </button>
            ))}
          {(selected.length > 0 || query) && (
            <Button variant="ghost" onClick={clear} className="rounded-full text-sm underline">
              Limpiar todo
            </Button>
          )}
        </div>
      </div>
      <div className="-mb-3 flex flex-wrap items-center justify-between gap-1 border-t pt-1">
        <p role="status" className="text-sm font-semibold tabular-nums">
          {results.length === exercises.length
            ? count(results.length)
            : `${results.length} de ${count(exercises.length)}`}
        </p>
        <label className="relative inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium focus-within:ring-2 focus-within:ring-ring">
          <ArrowDownUp aria-hidden className="size-4" />
          <span>{sort === 'duration' ? 'Duración' : sorts[sort]}</span>
          <ChevronDown aria-hidden className="size-4" />
          <select
            className="absolute inset-0 h-full min-h-11 w-full cursor-pointer opacity-0"
            aria-label="Ordenar por"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as Sort);
              setLimit(batch);
            }}
          >
            {Object.entries(sorts).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {results.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
          {results.slice(0, limit).map(({ e, text }, i) => {
            const media = demos[e.slug];
            const kind = media?.video ? 'Video' : media?.frames ? 'Ilustración' : 'Mapa muscular';
            return (
              <li key={e.slug} className="relative min-w-0">
                <button
                  onClick={() => setActive(e)}
                  aria-haspopup="dialog"
                  className="group flex size-full flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-xs transition-colors hover:border-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Thumbnail exercise={e} eager={i < 3} />
                  <span className="sr-only">{kind} · </span>
                  <span className="flex w-full flex-1 flex-col gap-2 p-4">
                    <span className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="rounded-md bg-muted px-2 py-1 font-medium" lang={pack.locale}>
                        {pack.difficulties[e.difficulty]}
                      </span>
                      <span className="font-semibold text-highlight" lang={pack.locale} dir="auto">
                        {e.primaryMuscles.map((k) => pack.muscles[k]).join(' · ')}
                      </span>
                    </span>
                    <span
                      lang={pack.locale}
                      dir="auto"
                      className="text-base font-bold leading-tight [overflow-wrap:anywhere]"
                    >
                      {text.name}
                    </span>
                    <span lang={pack.locale} dir="auto" className="mt-auto text-sm text-muted-foreground">
                      {e.equipment.map((k) => pack.equipment[k]).join(' · ')}
                    </span>
                  </span>
                </button>
                <Button
                  variant={session.includes(e) ? 'brand' : 'secondary'}
                  size="icon"
                  className="absolute right-2 top-2 rounded-full shadow-md"
                  aria-label={
                    session.includes(e) ? `Ver en mi sesión · ${text.name}` : `Sumar a mi sesión · ${text.name}`
                  }
                  onClick={() => choose(e)}
                >
                  {session.includes(e) ? <Check aria-hidden /> : <Plus aria-hidden />}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="grid justify-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
          <Search aria-hidden className="size-7 text-muted-foreground" />
          <h2 className="font-bold">No encontramos ejercicios</h2>
          <p className="text-sm text-muted-foreground">Probá con otro nombre o sacá algún filtro.</p>
          <Button
            variant="outline"
            onClick={() => {
              clear();
              search.current?.focus();
            }}
          >
            Ver todos
          </Button>
        </div>
      )}
      {results.length > limit && (
        <Button className="mx-auto rounded-full" variant="outline" size="lg" onClick={() => setLimit(limit + batch)}>
          Ver más ejercicios ({limit} de {results.length}) <ChevronDown aria-hidden />
        </Button>
      )}
      <footer className="grid gap-1 border-t pt-4">
        <CatalogCredit />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Imágenes orientativas de Open Exercise Illustrations y videos de Workout Free Videos (
          <a
            className="underline"
            href="https://creativecommons.org/publicdomain/zero/1.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC0
          </a>
          ). Secuencias de{' '}
          <a
            className="underline"
            href="https://github.com/InlitX/GymMane/blob/782a9960eac14ac7009f43ea1987556c5fada6d7/CREDITS.md"
            target="_blank"
            rel="noreferrer"
          >
            GymMane de InlitX
          </a>
          , videos y portadas de Goulart en wger adaptados bajo{' '}
          <a
            className="underline"
            href="https://creativecommons.org/licenses/by-sa/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 4.0
          </a>
          . Consultá la fuente en cada ficha.
        </p>
      </footer>
      {mapOpen && (
        <Modal
          title="Mapa muscular"
          close={() => setMapOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setFilters({ ...filters, primaryMuscles: [] });
                  setLimit(batch);
                }}
              >
                Borrar zonas
              </Button>
              <Button variant="brand" onClick={() => setMapOpen(false)}>
                Ver {count(results.length)}
              </Button>
            </>
          }
        >
          <MusclePicker selected={filters.primaryMuscles ?? []} toggle={(value) => toggle('primaryMuscles', value)} />
        </Modal>
      )}
      {filterOpen && (
        <Modal
          title="Filtros"
          close={() => setFilterOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setFilters({});
                  setLimit(batch);
                }}
              >
                Borrar filtros
              </Button>
              <Button variant="brand" onClick={() => setFilterOpen(false)}>
                Ver {count(results.length)}
              </Button>
            </>
          }
        >
          <div className="grid gap-5">
            <p className="text-sm text-muted-foreground">
              Podés elegir varias opciones de cada grupo. Los grupos se combinan entre sí.
            </p>
            {groupKeys.map((key) => (
              <fieldset key={key} className="min-w-0">
                <legend className="mb-2 font-bold">{groups[key].name}</legend>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(groups[key].options).map(([value, name]) => {
                    const pressed = filters[key]?.includes(value) ?? false;
                    return (
                      <button key={value} aria-pressed={pressed} onClick={() => toggle(key, value)} className={chip}>
                        {pressed && <Check aria-hidden className="size-4" />}
                        {name}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        </Modal>
      )}
      {active && (
        <Modal
          title={<bdi lang={pack.locale}>{pack.exercises[active.slug]!.name}</bdi>}
          close={() => setActive(null)}
          footer={
            <Button
              variant="brand"
              className="w-full rounded-xl sm:w-auto"
              onClick={() => {
                setActive(null);
                choose(active);
              }}
            >
              {session.includes(active) ? (
                <>
                  <Check aria-hidden />
                  Ver mi sesión
                </>
              ) : (
                <>
                  <Plus aria-hidden />
                  Sumar a mi sesión
                </>
              )}
            </Button>
          }
        >
          <ExerciseDetails exercise={active} pack={pack} />
        </Modal>
      )}
    </div>
  );
}
