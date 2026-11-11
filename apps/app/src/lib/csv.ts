import Papa from 'papaparse';

/**
 * Planilla para Excel en español: BOM, punto y coma, y fórmulas neutralizadas.
 * Los nombres los escriben los propios socios: "=HYPERLINK(...)" no se tiene que ejecutar en la PC del dueño.
 */
export function toCsv(fields: string[], rows: string[][]): string {
  return `\uFEFF${Papa.unparse({ fields, data: rows }, { delimiter: ';', escapeFormulae: true })}`;
}
