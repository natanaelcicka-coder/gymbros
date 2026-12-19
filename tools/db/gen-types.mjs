// atajo: PGlite 0.4.6 es la última con Postgres 17 (0.5 = PG 18, 0.6 = PG 19), subir cuando Supabase cambie de versión mayor
// Genera packages/db/src/database.types.ts aplicando las migraciones en PGlite (Postgres 17 en WASM).
// Es el sustituto sin Docker de `supabase gen types typescript --local`, y de paso prueba
// que las migraciones aplican desde cero. Uso: node tools/db/gen-types.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MIGRATIONS = join(ROOT, "supabase", "migrations");
const OUT = join(ROOT, "packages", "db", "src", "database.types.ts");
const DOCS_SQL = join(ROOT, "docs", "implementacion-v1", "sql");

export async function applyMigrations(db, { silent = false } = {}) {
  await db.exec(
    readFileSync(join(DOCS_SQL, "prueba-rapida", "stubs.sql"), "utf8"),
  );
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    // 0009 usa pg_cron, pg_net y el Vault: no existen en PGlite (se aplica en Supabase local).
    .filter((f) => !f.includes("cron_storage") && !f.endsWith("_storage.sql"))
    .sort();
  for (const f of files) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
      if (!silent) console.log("OK  ", f);
    } catch (e) {
      console.error("FAIL", f, e.message);
      throw e;
    }
  }
  return files;
}

const SCALARS = {
  uuid: "string",
  text: "string",
  varchar: "string",
  "character varying": "string",
  char: "string",
  bpchar: "string",
  name: "string",
  citext: "string",
  bytea: "string",
  inet: "string",
  cidr: "string",
  macaddr: "string",
  tsvector: "string",
  int2: "number",
  int4: "number",
  int8: "number",
  smallint: "number",
  integer: "number",
  bigint: "number",
  oid: "number",
  numeric: "number",
  decimal: "number",
  real: "number",
  float4: "number",
  float8: "number",
  "double precision": "number",
  money: "number",
  bool: "boolean",
  boolean: "boolean",
  json: "Json",
  jsonb: "Json",
  record: "Json",
  date: "string",
  timestamp: "string",
  "timestamp without time zone": "string",
  timestamptz: "string",
  "timestamp with time zone": "string",
  time: "string",
  timetz: "string",
  interval: "string",
};

function tsType(sqlType, enums, composites) {
  // numeric(12,2) → numeric, character varying(80) → character varying
  const clean = sqlType.replace(/\(.*\)$/, "");
  const array = clean.endsWith("[]");
  const base = array ? clean.slice(0, -2) : clean;
  let ts;
  if (enums.has(base)) ts = `Database["public"]["Enums"]["${base}"]`;
  else if (composites.has(base))
    ts = `Database["public"]["Tables"]["${base}"]["Row"]`;
  else ts = SCALARS[base] ?? "Json";
  return array ? `${ts}[]` : ts;
}

const indent = (s, n) => s.replace(/^/gm, " ".repeat(n));

async function main() {
  const db = new PGlite();
  await applyMigrations(db);

  const enumRows = (
    await db.query(`
      select t.typname as name, string_agg(e.enumlabel, ',' order by e.enumsortorder) as labels
      from pg_type t
      join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public'
      group by t.typname order by t.typname`)
  ).rows;
  const enums = new Map(enumRows.map((r) => [r.name, r.labels.split(",")]));

  const colRows = (
    await db.query(`
      select c.relname as table_name, c.relkind as kind, a.attname as column_name,
             format_type(a.atttypid, a.atttypmod) as data_type, a.attnotnull as not_null
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'public' and c.relkind in ('r', 'v')
      order by c.relname, a.attnum`)
  ).rows;

  const composites = new Set(
    colRows.filter((r) => r.kind === "r").map((r) => r.table_name),
  );

  const tables = new Map();
  for (const row of colRows) {
    if (!tables.has(row.table_name))
      tables.set(row.table_name, { kind: row.kind, columns: [] });
    tables.get(row.table_name).columns.push(row);
  }

  const fnRows = (
    await db.query(`
      select p.proname as name,
             coalesce(p.proargnames, '{}') as names,
             coalesce(p.proargmodes, '{}') as modes,
             string_to_array(oidvectortypes(p.proargtypes), ', ') as types,
             format_type(p.prorettype, null) as rettype,
             p.proretset as retset,
             p.pronargdefaults as defaults
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f'
      order by p.proname`)
  ).rows;

  const functions = new Map();
  for (const fn of fnRows) {
    const argNames = Array.isArray(fn.names) ? fn.names : [...fn.names];
    const argModes = Array.isArray(fn.modes) ? fn.modes : [...fn.modes];
    const types = fn.types.filter(Boolean);

    const args = [];
    const outCols = [];
    types.forEach((t, i) => {
      const name = argNames[i] ?? `arg${i + 1}`;
      const mode = argModes[i] ?? "i";
      if (mode === "t") outCols.push({ name, type: t });
      else if (mode === "o") outCols.push({ name, type: t });
      else args.push({ name, type: t });
    });

    // Los últimos N argumentos con DEFAULT son opcionales, como genera el CLI de Supabase.
    const optionalFrom = args.length - Number(fn.defaults ?? 0);
    args.forEach((a, i) => (a.optional = i >= optionalFrom));

    let returns;
    if (outCols.length > 0) {
      const body = outCols
        .map((c) => `${c.name}: ${tsType(c.type, enums, composites)}`)
        .join("; ");
      returns = `{ ${body} }`;
    } else {
      returns = tsType(fn.rettype, enums, composites);
    }
    if (fn.retset) returns = `(${returns})[]`;
    if (returns === "undefined") returns = "undefined";
    functions.set(fn.name, { args, returns });
  }

  const tablesOut = [];
  const viewsOut = [];
  for (const [name, { kind, columns }] of [...tables].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const row = columns
      .map(
        (c) =>
          `  ${c.column_name}: ${tsType(c.data_type, enums, composites)}${c.not_null ? "" : " | null"};`,
      )
      .join("\n");
    const insert = columns
      .map(
        (c) =>
          `  ${c.column_name}?: ${tsType(c.data_type, enums, composites)}${c.not_null ? "" : " | null"};`,
      )
      .join("\n");
    const block = `      ${name}: {\n        Row: {\n${indent(row, 6)}\n        };\n        Insert: {\n${indent(insert, 6)}\n        };\n        Update: {\n${indent(insert, 6)}\n        };\n        Relationships: [];\n      };`;
    (kind === "v" ? viewsOut : tablesOut).push(block);
  }

  const enumsOut = [...enums]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([name, labels]) =>
        `      ${name}: ${labels.map((l) => `"${l}"`).join(" | ")};`,
    );

  const fnOut = [...functions]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, { args, returns }]) => {
      const argBlock = args.length
        ? `{\n${args.map((a) => `          ${a.name}${a.optional ? "?" : ""}: ${tsType(a.type, enums, composites)};`).join("\n")}\n        }`
        : "never";
      return `      ${name}: {\n        Args: ${argBlock};\n        Returns: ${returns};\n      };`;
    });

  const out = `// GENERADO por tools/db/gen-types.mjs a partir de supabase/migrations. No editar a mano.
// Para regenerarlo: pnpm db:types

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
${tablesOut.join("\n")}
    };
    Views: {
${viewsOut.join("\n") || "      [_ in never]: never"}
    };
    Functions: {
${fnOut.join("\n")}
    };
    Enums: {
${enumsOut.join("\n")}
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
`;

  writeFileSync(OUT, out, "utf8");
  console.log(
    `\n${tables.size} tablas/vistas, ${functions.size} funciones, ${enums.size} enums → ${OUT}`,
  );
  await db.close();
}

if (process.argv[1] && process.argv[1].endsWith("gen-types.mjs")) await main();
