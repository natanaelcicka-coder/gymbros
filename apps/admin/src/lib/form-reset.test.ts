import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Auditoría 4 (#4): FeatureForm y CreatePromo se rearman desde el estado que devuelve la acción (state.features,
// state.values), así que el reset de React no pierde lo elegido. Va la cantidad por archivo para que un formulario
// nuevo en el mismo archivo no pase de largo. Un formulario nuevo usa useFormAction, no se suma acá.
const REBUILT_FROM_STATE: Record<string, number> = {
  'app/(admin)/planes/plan-forms.tsx': 1,
  'app/(admin)/promociones/promo-forms.tsx': 1,
  // Emitir factura: las fechas y el monto vuelven de state.values; la casilla de fechas que se pisan aparece recién con el aviso.
  'app/(admin)/facturacion/billing-forms.tsx': 1,
};

const tsxFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? tsxFiles(path.join(dir, entry.name))
      : entry.name.endsWith('.tsx')
        ? [path.join(dir, entry.name)]
        : [],
  );

// atajo: copia del detector de apps/app/src/components/keep-form-values.test.ts; si se toca uno, se toca el otro.
/** Los <form action={…}> con casilla, radio o select y sin onSubmit: React los resetea cuando la acción devuelve un error. */
function resettableForms(source: string): number[] {
  return [...source.matchAll(/<form\b([^>]*(?:=>[^>]*)*)>([\s\S]*?)<\/form>/g)]
    .filter(([, tag = '', body = '']) => {
      const fields = /type="(checkbox|radio)"|<select\b/.test(body);
      return /\baction=\{/.test(tag) && fields && !/\bonSubmit=/.test(tag);
    })
    .map((match) => source.slice(0, match.index).split('\n').length);
}

describe('Admin: formularios que no pierden lo elegido cuando la acción falla', () => {
  it('detecta el select en un <form action> sin onSubmit, y no al que usa useFormAction', () => {
    const body = '<select name="medio" defaultValue="transfer"></select></form>';
    expect(resettableForms(`<form action={payAction} className="grid">${body}`)).toEqual([1]);
    expect(resettableForms(`<form {...payForm} className="grid">${body}`)).toEqual([]);
  });

  it('ningún formulario de la Admin con casilla, radio o select se resetea con un error', () => {
    const found = tsxFiles(SRC).flatMap((file) => {
      const relative = path.relative(SRC, file).replaceAll('\\', '/');
      const lines = resettableForms(readFileSync(file, 'utf8'));
      if (lines.length === REBUILT_FROM_STATE[relative]) return [];
      return lines.map((line) => `${relative}:${line}`);
    });
    expect(found).toEqual([]);
  });
});
