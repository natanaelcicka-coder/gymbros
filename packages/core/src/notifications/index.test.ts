import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderEmail, TEMPLATE_NAMES } from './index';

// Si una migración encola un aviso con una plantilla que no existe, el worker falla
// en silencio y el socio no recibe nada: este test lo agarra antes.
const MIGRATIONS = fileURLToPath(new URL('../../../../supabase/migrations', import.meta.url));

describe('plantillas de avisos', () => {
  it('toda plantilla usada en SQL existe y se renderiza', () => {
    const used = new Set<string>();
    for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'))) {
      const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
      for (const match of sql.matchAll(/'([a-z_]+\.v[0-9]+)'/g)) used.add(match[1]!);
    }

    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !TEMPLATE_NAMES.includes(name))).toEqual([]);
    for (const name of used) expect(() => renderEmail(name, {})).not.toThrow();
  });

  it('falla con una plantilla desconocida', () => {
    expect(() => renderEmail('no_existe.v9', {})).toThrow();
  });
});
