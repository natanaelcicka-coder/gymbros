import { statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  browse,
  demos,
  es,
  exercises,
  indexCatalog,
  languages,
  loadLanguage,
  toggleFilter,
  type Filters,
  type Sort,
} from './catalog';

const index = indexCatalog(es);
const find = (q: string, filters: Filters = {}, sort: Sort = 'featured') =>
  browse(index, q, filters, sort, 'es').map((r) => r.e);
const bench = exercises.find((x) => x.slug === 'barbell-bench-press')!;

describe('Biblioteca de ejercicios', () => {
  it('encuentra nombres y alias en ambos idiomas, músculos secundarios, equipo e ID', () => {
    for (const query of ['press banca', 'BB bench press', 'triceps PECHO banco', 'barbell-bench-press', '#19']) {
      expect(find(query)).toContain(bench);
    }
    expect(find('#19')).toEqual([bench]);
    expect(find('zzzz-404')).toEqual([]);
    expect(find('  ')).toHaveLength(697);
  });
  it('combina grupos y admite varias alternativas en el mismo grupo', () => {
    const filters = toggleFilter(
      {
        equipment: ['Band'],
        primaryMuscles: ['Chest'],
        side: ['both'],
        mechanic: ['compound'],
        forceType: ['push'],
        difficulty: ['intermediate'],
        movementPattern: ['Push'],
      },
      'equipment',
      'Barbell',
    );
    expect(find('', filters)).toContain(bench);
    expect(find('', toggleFilter(filters, 'equipment', 'Barbell'))).not.toContain(bench);
    expect(find('', { primaryMuscles: ['Triceps'] })).not.toContain(bench);
    expect(find('', { side: ['one'] }).every((e) => e.isUnilateral)).toBe(true);
    expect(find('', { media: ['video'] })).toHaveLength(118);
    expect(find('', { media: ['frames'] })).toHaveLength(326);
    expect(find('', { media: ['video', 'frames'] })).toHaveLength(350);
  });
  it('ordena sin cambiar los datos originales', () => {
    const durations = find('', {}, 'duration').map((r) => r.durationSeconds);
    expect(durations).toEqual([...durations].sort((a, b) => a - b));
    const az = find('', {}, 'az');
    expect(find('', {}, 'za')[0]).toBe(az.at(-1));
    expect(find('')[0]).toBe(bench);
  });
  it('ofrece los 697 ejercicios completos en los 13 idiomas y conserva la búsqueda local', async () => {
    expect(languages).toHaveLength(13);
    for (const { locale } of languages) {
      const lang = await loadLanguage(locale);
      expect(lang.locale).toBe(locale);
      const indexed = indexCatalog(lang);
      expect(
        indexed.every(
          ({ text, e }) =>
            text.name &&
            (text.description || locale === 'en') &&
            lang.difficulties[e.difficulty] &&
            e.equipment.every((k) => lang.equipment[k]) &&
            [...e.primaryMuscles, ...e.secondaryMuscles].every((k) => lang.muscles[k]) &&
            e.movementPattern.every((k) => lang.movementPatterns[k]),
        ),
      ).toBe(true);
      expect(browse(indexed, 'press de banca', {}, 'featured', locale)[0]?.e).toBe(bench);
    }
    await expect(loadLanguage('../media')).rejects.toThrow();
  });
  it('solo usa recursos disponibles y no incluye los medios restringidos de MoveKit', () => {
    const slugs = new Set(exercises.map((e) => e.slug));
    expect(slugs.size).toBe(697);
    expect(exercises.every((e) => e.url === 'https://movekit.com/exercises/' + e.slug)).toBe(true);
    expect(JSON.stringify([exercises, demos])).not.toContain('previews.movekit.com');
    for (const [slug, demo] of Object.entries(demos)) {
      expect(slugs.has(slug)).toBe(true);
      const file = (name: string) => statSync(join('public', 'exercise-media', slug, name)).size;
      if (demo.video) {
        expect(demo.video.source).toMatch(/^(https:\/\/wger\.de\/media\/exercise-video\/\d+\/[\w-]+\.mp4|[\w-]+)$/i);
        expect(demo.video.seconds).toBeGreaterThan(0);
        expect(file('clip.mp4')).toBeGreaterThan(0);
        expect(file('cover.webp')).toBeGreaterThan(0);
      }
      if (demo.frames) {
        expect(demo.illustration ?? demo.gymMane).toBeTruthy();
        expect([1, 2, 3]).toContain(demo.frames);
        for (let i = 0; i < demo.frames; i++) {
          if (demo.gymMane) {
            expect(demo.gymMane).toMatch(/^[a-z0-9-]+$/);
            expect(
              statSync(join('public', 'exercise-media', 'gymmane', demo.gymMane, i + '.svg')).size,
            ).toBeGreaterThan(0);
          } else expect(file(i + '.webp')).toBeGreaterThan(0);
        }
      }
    }
  });
});
