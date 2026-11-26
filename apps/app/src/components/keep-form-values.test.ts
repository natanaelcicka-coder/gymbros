import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Formularios con casilla, radio o select que todavía se resetean con un error (auditoría 4, A2). Son de otros
// arreglos: al corregir uno, se saca de acá. No se suma ninguno nuevo.
const PENDING = [
  'app/(business)/panel/[slug]/cadena/gym-chain-forms.tsx',
  'app/(business)/panel/[slug]/equipo/staff-forms.tsx',
  'app/(business)/panel/[slug]/planes/plan-forms.tsx',
  'app/(business)/panel/[slug]/planes/plan-row-actions.tsx',
  'app/(business)/panel/[slug]/planes/[planId]/edit-forms.tsx',
  'app/(business)/panel/[slug]/socios/[id]/membership-forms.tsx',
  'app/(business)/panel/[slug]/socios/[id]/transfer-member.tsx',
  'app/(business)/panel/[slug]/solicitudes/request-forms.tsx',
  'app/(public)/signup/signup-form.tsx',
  'app/cadena/[id]/chain-forms.tsx',
  'app/onboarding/onboarding-form.tsx',
];

const tsxFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? tsxFiles(path.join(dir, entry.name))
      : entry.name.endsWith('.tsx')
        ? [path.join(dir, entry.name)]
        : [],
  );

/** Los <form action={…}> con casilla, radio o select y sin onSubmit: React los resetea cuando la acción devuelve un error. */
function resettableForms(source: string): number[] {
  return [...source.matchAll(/<form\b([^>]*(?:=>[^>]*)*)>([\s\S]*?)<\/form>/g)]
    .filter(([, tag = '', body = '']) => {
      const fields = /type="(checkbox|radio)"|<select\b/.test(body);
      return /\baction=\{/.test(tag) && fields && !/\bonSubmit=/.test(tag);
    })
    .map((match) => source.slice(0, match.index).split('\n').length);
}

describe('formularios que no pierden lo elegido cuando la acción falla', () => {
  it('detecta la casilla en un <form action> sin onSubmit, y no al que ya lo tiene', () => {
    const body = '<input type="checkbox" name="sharePhone" defaultChecked /></form>';
    expect(resettableForms(`<form action={action} className="grid">${body}`)).toEqual([1]);
    expect(resettableForms(`<form action={action} onSubmit={keepFormValues(action)}>${body}`)).toEqual([]);
    expect(
      resettableForms(`<form\n action={action}\n onSubmit={(event) => {\n event.preventDefault();\n }}\n>${body}`),
    ).toEqual([]);
    expect(resettableForms('<form action={action}><input name="city" /></form>')).toEqual([]);
  });

  it('ningún formulario de la app con casilla, radio o select se resetea (salvo los pendientes anotados)', () => {
    const found = tsxFiles(SRC).flatMap((file) => {
      const relative = path.relative(SRC, file).replaceAll('\\', '/');
      if (PENDING.includes(relative)) return [];
      return resettableForms(readFileSync(file, 'utf8')).map((line) => `${relative}:${line}`);
    });
    expect(found).toEqual([]);
  });
});
