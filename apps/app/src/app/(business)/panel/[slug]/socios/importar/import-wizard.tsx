'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Button, Input, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import {
  commitImportAction,
  previewImportAction,
  readCsvAction,
  type ColumnMapping,
  type ImportState,
} from '@/server/actions/imports';

// Con BOM: si no, Excel en español abre la plantilla en Windows-1252 y rompe los acentos.
const TEMPLATE =
  '\uFEFFnumero_socio;nombre;telefono;email;plan;pagado_hasta\n184;Juan Pérez;11 5555 5555;juan@mail.com;Mensual;31/12/2026\n';

const EMPTY: ColumnMapping = { name: '', phone: '', email: '', plan: '', paidUntil: '', number: '' };

// Qué buscar en el encabezado para proponer cada columna.
const HINTS: Record<keyof ColumnMapping, string[]> = {
  name: ['nombre', 'name'],
  phone: ['tel', 'cel', 'phone'],
  email: ['mail'],
  plan: ['plan'],
  paidUntil: ['pag', 'venc', 'hasta'],
  number: ['num', 'nro', 'n°', 'socio'],
};

const ERRORS: Record<string, string> = {
  nombre: 'falta el nombre',
  sin_contacto: 'sin teléfono ni email',
  telefono: 'teléfono que no entendemos',
  email: 'email inválido',
  numero: 'N° inválido',
  numero_en_uso: 'N° ya usado por otro socio',
  numero_repetido: 'N° repetido en el archivo',
  fecha: 'fecha que no entendemos (usá dd/mm/aaaa)',
  plan: 'no hay un plan con ese nombre',
};

/** Propone una columna por campo sin repetir: el nombre del encabezado manda. */
function detectMapping(headers: string[]): ColumnMapping {
  const used = new Set<string>();
  const result = { ...EMPTY };
  for (const key of ['number', 'name', 'phone', 'email', 'plan', 'paidUntil'] as (keyof ColumnMapping)[]) {
    const found = headers.find((h) => !used.has(h) && HINTS[key].some((hint) => h.toLowerCase().includes(hint)));
    if (found) {
      used.add(found);
      result[key] = found;
    }
  }
  return result;
}

export function ImportWizard({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, setState] = useState<ImportState>({});
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  // Uno por vista previa: si se reintenta la confirmación, la base reconoce el lote y no duplica fichas.
  const [importId, setImportId] = useState('');
  const [pending, startTransition] = useTransition();

  const run = (action: (prev: ImportState, fd: FormData) => Promise<ImportState>, fd: FormData) => {
    startTransition(async () => {
      // Sin el catch, un corte de red manda a error.tsx y se pierde la vista previa (y su importId).
      const next = await action({}, fd).catch(
        (): ImportState => ({ error: 'Sin conexión. Probá de nuevo: no se duplican fichas.' }),
      );
      // Antes el select mostraba la columna detectada pero el estado quedaba vacío: se tenía que elegir de nuevo.
      if (next.step === 'map' && next.headers) setMapping(detectMapping(next.headers));
      // Las elecciones van por número de fila: las de otro archivo mandarían "Omitir" o "Vincular" a otro socio.
      if (next.step === 'preview') {
        setImportId(crypto.randomUUID());
        setDecisions({});
      }
      // Si falla la confirmación, la vista previa queda para reintentar con el mismo importId.
      if (action === commitImportAction && next.error) setState((prev) => ({ ...prev, error: next.error }));
      else setState(next);
    });
  };

  const base = () => {
    const fd = new FormData();
    fd.set('gymId', gymId);
    return fd;
  };

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'plantilla-socios.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (state.step === 'done' && state.result) {
    return (
      <div className="grid gap-3">
        <h2 className="text-lg font-medium">Listo</h2>
        <p className="text-sm">
          {state.result.created} fichas creadas · {state.result.skipped} omitidas · {state.result.linked} vinculadas
          {state.result.limit_reached > 0 && ` · ${state.result.limit_reached} quedaron sin plan por el límite`}.
        </p>
        {state.result.limit_reached > 0 && (
          <p className="text-sm text-muted-foreground">
            Esas fichas se crearon igual, pero sin membresía. Pasate a un plan más grande para sumarles el plan.
          </p>
        )}
        {(state.result.no_plan ?? 0) > 0 && (
          <p className="text-sm text-muted-foreground">
            {state.result.no_plan} quedaron sin plan porque «pagó hasta» es de hace más de 31 días (o el plan no tenía
            precio a esa fecha). Asignáselo desde la ficha de cada socio.
          </p>
        )}
        <Button asChild>
          <Link href={`/panel/${slug}/socios`}>Ver socios</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      {/* Paso 1 · Subir */}
      <section className="grid gap-2">
        <h2 className="text-lg font-medium">1. Subí la planilla</h2>
        <p className="text-xs text-muted-foreground">
          CSV de hasta 2 MB y 2000 filas. Columnas: N° de socio (si ya numerabas), nombre, teléfono, email, plan, pagado
          hasta.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const chosen = e.target.files?.[0] ?? null;
              setFile(chosen);
              const fd = base();
              if (chosen) fd.set('file', chosen);
              run(readCsvAction, fd);
            }}
            aria-label="Archivo CSV"
          />
          <Button type="button" variant="outline" onClick={downloadTemplate}>
            Descargar plantilla
          </Button>
        </div>
      </section>

      {/* Paso 2 · Mapear columnas */}
      {state.headers && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">2. ¿Qué columna es cada cosa?</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ['name', 'Nombre (obligatorio)'],
                ['phone', 'Teléfono'],
                ['email', 'Email'],
                ['plan', 'Plan'],
                ['paidUntil', 'Pagado hasta'],
                ['number', 'N° de socio (si ya numerabas)'],
              ] as [keyof ColumnMapping, string][]
            ).map(([key, label]) => (
              <div key={key} className="grid gap-1.5">
                <Label htmlFor={`map-${key}`}>{label}</Label>
                <select
                  id={`map-${key}`}
                  value={mapping[key]}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
                >
                  <option value="">—</option>
                  {state.headers?.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <Button
            type="button"
            disabled={pending || !file || !mapping.name}
            onClick={() => {
              const fd = base();
              if (file) fd.set('file', file);
              fd.set('mapName', mapping.name);
              fd.set('mapPhone', mapping.phone);
              fd.set('mapEmail', mapping.email);
              fd.set('mapPlan', mapping.plan);
              fd.set('mapPaidUntil', mapping.paidUntil);
              fd.set('mapNumber', mapping.number);
              run(previewImportAction, fd);
            }}
          >
            {pending ? 'Revisando…' : 'Ver la vista previa'}
          </Button>
        </section>
      )}

      {/* Paso 3 · Vista previa */}
      {state.preview && state.preview.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">3. Revisá fila por fila</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>N°</TableHead>
                <TableHead>Nombre</TableHead>
                <TableHead>Teléfono</TableHead>
                <TableHead>Problemas</TableHead>
                <TableHead>Qué hago</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody key={importId}>
              {state.preview.map((row) => (
                <TableRow key={row.row}>
                  <TableCell>{row.row}</TableCell>
                  <TableCell className="font-mono">{row.member_number ?? 'automático'}</TableCell>
                  <TableCell>{row.display_name ?? '—'}</TableCell>
                  <TableCell>{row.phone_hint ? `•••• ${row.phone_hint}` : '—'}</TableCell>
                  <TableCell className="text-sm">
                    {row.errors.length > 0 && (
                      <span className="text-destructive">{row.errors.map((e) => ERRORS[e] ?? e).join(', ')}</span>
                    )}
                    {row.dup_in_file_rows.length > 0 && (
                      <span className="ml-1 text-muted-foreground">
                        repetida en filas {row.dup_in_file_rows.join(', ')}
                      </span>
                    )}
                    {row.existing_member_id && <span className="ml-1 text-warning">ya está cargada</span>}
                  </TableCell>
                  <TableCell>
                    <select
                      aria-label={`Decisión para la fila ${row.row}`}
                      defaultValue={
                        row.errors.length > 0
                          ? 'skip'
                          : row.existing_member_id
                            ? `link:${row.existing_member_id}`
                            : 'create'
                      }
                      onChange={(e) => setDecisions((prev) => ({ ...prev, [String(row.row)]: e.target.value }))}
                      className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
                      disabled={row.errors.length > 0}
                    >
                      <option value="create">Crear</option>
                      <option value="skip">Omitir</option>
                      {row.existing_member_id && (
                        <option value={`link:${row.existing_member_id}`}>Es la ficha que ya existe</option>
                      )}
                    </select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {/* Paso 4 · Confirmar */}
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              const fd = base();
              fd.set('importId', importId);
              fd.set('payload', state.payload ?? '');
              // Lo que se ve en cada select es lo que se manda: las filas con errores se omiten y las que ya
              // existen se vinculan salvo que se elija otra cosa (antes iban como "crear" y duplicaban fichas).
              const effective = Object.fromEntries(
                (state.preview ?? []).map((row) => [
                  String(row.row),
                  row.errors.length > 0
                    ? 'skip'
                    : (decisions[String(row.row)] ??
                      (row.existing_member_id ? `link:${row.existing_member_id}` : 'create')),
                ]),
              );
              fd.set('decisions', JSON.stringify(effective));
              run(commitImportAction, fd);
            }}
          >
            {pending ? 'Importando…' : '4. Confirmar importación'}
          </Button>
        </section>
      )}
    </div>
  );
}
