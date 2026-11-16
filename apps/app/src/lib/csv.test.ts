import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('neutraliza fórmulas en los nombres que escriben los socios', () => {
    const csv = toCsv(['Nombre'], [['=HYPERLINK("http://x","clic")'], ['+54 11'], ['@SUM(A1)'], ['-2+3']]);
    const lines = csv.replace('\uFEFF', '').split('\r\n').slice(1);
    for (const line of lines) expect(line.replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('también con un salto de línea en el medio o al final', () => {
    const csv = toCsv(['Nombre'], [['=HYPERLINK("http://x",\n"clic")'], ['=1+1\n']]);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",\n""clic"")"`);
    expect(csv).toContain(`"'=1+1\n"`);
  });

  it('usa BOM y punto y coma para Excel en español', () => {
    const csv = toCsv(['A', 'B'], [['1', 'Juan; Pérez']]);
    expect(csv.startsWith('\uFEFFA;B')).toBe(true);
    expect(csv).toContain('"Juan; Pérez"');
  });
});
