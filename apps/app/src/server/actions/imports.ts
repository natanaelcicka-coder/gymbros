'use server';

import Papa from 'papaparse';
import { z } from 'zod';
import { protectEmail, protectPhone, rethrowConfigError } from '@gymbros/crypto';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type ImportState = {
  error?: string;
  headers?: string[];
  preview?: {
    row: number;
    display_name: string | null;
    phone_hint: string | null;
    member_number: number | null;
    errors: string[];
    dup_in_file_rows: number[];
    existing_member_id: string | null;
  }[];
  payload?: string;
  result?: {
    rows: { row: number; status: string; gym_member_id?: string }[];
    created: number;
    skipped: number;
    linked: number;
    limit_reached: number;
    no_plan?: number;
  };
  step?: 'map' | 'preview' | 'done';
};

export type ColumnMapping = {
  name: string;
  phone: string;
  email: string;
  plan: string;
  paidUntil: string;
  number: string;
};

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

async function parseCsv(file: File): Promise<Record<string, string>[]> {
  if (file.size > MAX_BYTES) throw new Error('FILE_TOO_BIG');
  const text = decodeCsv(await file.arrayBuffer());
  // Papaparse detecta solo si el separador es ";" o ",".
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true, delimiter: '' });
  if (parsed.errors.length > 0 && parsed.data.length === 0) throw new Error('BAD_CSV');
  if (parsed.data.length > MAX_ROWS) throw new Error('TOO_MANY_ROWS');
  return parsed.data;
}

/** Excel en español guarda el CSV en Windows-1252: si no es UTF-8 válido, se lee así. El BOM lo saca TextDecoder. */
function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** "5/1/2027", "05/01/27", "31/12/2026" o "2026-12-31" → "aaaa-mm-dd"; null si no es una fecha que exista. */
function toIsoDate(value: string): string | null {
  const raw = value.trim();
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  let year: number, month: number, day: number;
  if (dmy) [day, month, year] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3]) + (dmy[3]!.length === 2 ? 2000 : 0)];
  else if (ymd) [year, month, day] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return null;
  // 31/02 pasaría la regex y rompería el ::date de la base con todo el lote: se valida que el día exista.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

const readMapping = (formData: FormData): ColumnMapping => ({
  name: field(formData, 'mapName'),
  phone: field(formData, 'mapPhone'),
  email: field(formData, 'mapEmail'),
  plan: field(formData, 'mapPlan'),
  paidUntil: field(formData, 'mapPaidUntil'),
  number: field(formData, 'mapNumber'),
});

/** Paso 1–2: lee el archivo y devuelve las columnas para mapear. */
export async function readCsvAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Elegí un archivo CSV.' };
  try {
    const rows = await parseCsv(file);
    const headers = Object.keys(rows[0] ?? {});
    if (headers.length === 0) return { error: 'El archivo no tiene encabezados.' };
    return { headers, step: 'map' };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'FILE_TOO_BIG') return { error: 'El archivo supera los 2 MB.' };
    if (message === 'TOO_MANY_ROWS') return { error: 'El archivo supera las 2000 filas.' };
    return { error: 'No pudimos leer el archivo. Tiene que ser un CSV con encabezados.' };
  }
}

/** Paso 3: normaliza, cifra y pide la vista previa (no escribe nada). */
export async function previewImportAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const gymId = field(formData, 'gymId');
  const file = formData.get('file');
  const mapping = readMapping(formData);
  if (!(file instanceof File) || !mapping.name) return { error: 'Elegí el archivo y la columna del nombre.' };
  if (!z.uuid().safeParse(gymId).success) return { error: 'No pudimos identificar el gimnasio.' };

  let rows: Record<string, string>[];
  try {
    rows = await parseCsv(file);
  } catch {
    return { error: 'No pudimos leer el archivo.' };
  }

  const supabase = await createClient();
  const plans = await supabase.from('gym_plans').select('id, name').eq('gym_id', gymId).eq('active', true);
  const planByName = new Map((plans.data ?? []).map((plan) => [plan.name.trim().toLowerCase(), plan.id]));

  // Lo que no entendimos de cada fila: sin esto la ficha se creaba sin plan, fecha o teléfono y nadie se enteraba.
  const flags = new Map<number, string[]>();
  const prepared = rows.map((row, index) => {
    const rowFlags: string[] = [];
    const phone = mapping.phone ? (row[mapping.phone] ?? '').trim() : '';
    const email = mapping.email ? (row[mapping.email] ?? '').trim() : '';
    let phoneValues: { encrypted: string; hmac: string; hint: string } | null = null;
    let emailValues: { encrypted: string; hmac: string; hint: string } | null = null;
    try {
      if (phone) phoneValues = protectPhone(phone);
    } catch (error) {
      rethrowConfigError(error);
      rowFlags.push('telefono');
    }
    try {
      if (email) emailValues = protectEmail(email);
    } catch (error) {
      rethrowConfigError(error);
      rowFlags.push('email');
    }
    const planName = mapping.plan ? (row[mapping.plan] ?? '').trim().toLowerCase() : '';
    const planId = planName ? (planByName.get(planName) ?? null) : null;
    if (planName && !planId) rowFlags.push('plan');
    const rawDate = mapping.paidUntil ? (row[mapping.paidUntil] ?? '').trim() : '';
    const dueDate = rawDate ? toIsoDate(rawDate) : null;
    if (rawDate && !dueDate) rowFlags.push('fecha');
    if (rowFlags.length > 0) flags.set(index + 1, rowFlags);
    return {
      row: index + 1,
      display_name: (row[mapping.name] ?? '').trim(),
      phone_enc: phoneValues?.encrypted ?? null,
      phone_hmac: phoneValues?.hmac ?? null,
      phone_hint: phoneValues?.hint ?? null,
      email_enc: emailValues?.encrypted ?? null,
      email_hmac: emailValues?.hmac ?? null,
      email_hint: emailValues?.hint ?? null,
      plan_id: planId,
      next_due_date: dueDate,
      // T60: el número que el gimnasio ya usaba ("184", "#0184"). La base lo valida y avisa si choca.
      member_number: mapping.number ? (row[mapping.number] ?? '').trim().replace(/^#/, '') || null : null,
    };
  });

  const { data, error } = await supabase.rpc('import_members_preview', {
    p_gym_id: gymId,
    p_rows: prepared as unknown as never,
  });
  if (error) return { error: toUserError(error).message };

  // Las filas con errores la vista previa las fuerza a "omitir".
  const preview = ((data as ImportState['preview']) ?? []).map((row) => ({
    ...row,
    errors: [...new Set([...row.errors, ...(flags.get(row.row) ?? [])])],
  }));
  // El cliente devuelve estas filas tal cual al confirmar: van cifradas, nunca en claro.
  return { preview, payload: JSON.stringify(prepared), step: 'preview' };
}

// La base vuelve a validar cada campo de la fila; acá solo se corta lo que no tiene forma de importación.
const commitSchema = z.object({
  gymId: z.uuid(),
  importId: z.uuid(),
  rows: z
    .array(z.looseObject({ row: z.number().int().positive() }))
    .min(1)
    .max(2000),
  decisions: z.record(z.string(), z.union([z.enum(['create', 'skip']), z.string().regex(/^link:[0-9a-f-]{36}$/)])),
});

/** Paso 4: confirma con la decisión de cada fila. Idempotente por importId. */
export async function commitImportAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  let input: z.infer<typeof commitSchema>;
  try {
    input = commitSchema.parse({
      gymId: field(formData, 'gymId'),
      importId: field(formData, 'importId'),
      rows: JSON.parse(field(formData, 'payload') || 'null'),
      decisions: JSON.parse(field(formData, 'decisions') || '{}'),
    });
  } catch {
    return { error: 'Faltan datos para confirmar. Volvé a cargar el archivo.' };
  }

  const rows = input.rows.map((row) => ({ ...row, decision: input.decisions[String(row.row)] ?? 'create' }));

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('import_members_commit', {
    p_gym_id: input.gymId,
    p_import_id: input.importId,
    p_rows: rows as unknown as never,
  });
  if (error) return { error: toUserError(error).message };

  return { result: data as unknown as ImportState['result'], step: 'done' };
}
