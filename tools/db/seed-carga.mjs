// Seed de carga para T54: 1 gimnasio con 5000 socios, 60.000 cuotas y 200.000 check-ins,
// más EXPLAIN ANALYZE de las consultas del plan. Corre en PGlite (sin Docker).
//
// OJO: los tiempos de PGlite (WASM, un solo hilo) NO son los de Supabase. Sirven para
// ver el plan (¿usa índices?) y detectar consultas que explotan; el veredicto de los
// 300 ms hay que darlo sobre Postgres real.
//
// Uso: pnpm db:carga            (PGlite)
//      pnpm db:carga --local    (Supabase local en Docker: el veredicto real; después, `supabase db reset`)
import { PGlite } from '@electric-sql/pglite';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIGRATIONS = join(ROOT, 'supabase', 'migrations');
const DOCS_SQL = join(ROOT, 'docs', 'implementacion-v1', 'sql');

const OWNER = '00000000-0000-0000-0000-0000000000c1';
const MEMBERS = 5000;
const PERIODS = 12;
const CHECKINS = 40;
const CLAIMS = JSON.stringify({ sub: OWNER, aal: 'aal2', role: 'authenticated' });
const local = process.argv.includes('--local');

let db, as;
if (local) {
  // Postgres real por psql dentro del contenedor. Los parámetros son constantes de este script, no entrada de usuarios.
  const project = /^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync(join(ROOT, 'supabase', 'config.toml'), 'utf8'))[1];
  const psql = (sql) =>
    execFileSync(
      'docker',
      ['exec', '-i', `supabase_db_${project}`, 'psql', '-U', 'postgres', '-Atq', '-v', 'ON_ERROR_STOP=1'],
      {
        input: sql,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    );
  const lit = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
  // Un select vuelve como JSON; un explain, línea por línea; lo demás no devuelve filas.
  const statement = (sql, params) => {
    const text = sql.replace(/\$(\d+)/g, (_, i) => lit(params[i - 1]));
    if (/^\s*explain/i.test(text))
      return {
        text,
        parse: (out) =>
          out
            .trimEnd()
            .split('\n')
            .map((l) => ({ 'QUERY PLAN': l })),
      };
    if (/^\s*select/i.test(text))
      return { text: `select coalesce(json_agg(t), '[]') from (${text}) t`, parse: (out) => JSON.parse(out) };
    return { text, parse: () => [] };
  };
  db = {
    query: async (sql, params = []) => {
      const s = statement(sql, params);
      return { rows: s.parse(psql(s.text + ';')) };
    },
  };
  as = async (sql, params = []) => {
    const s = statement(sql, params);
    const out = psql(
      `begin; set local request.jwt.claims = ${lit(CLAIMS)}; set local role authenticated;\n${s.text};\ncommit;`,
    );
    return { rows: s.parse(out) };
  };
} else {
  db = new PGlite();
  await db.exec(readFileSync(join(DOCS_SQL, 'prueba-rapida', 'stubs.sql'), 'utf8'));
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql') && !f.includes('cron_storage') && !f.endsWith('_storage.sql'))
    .sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  await db.exec(readFileSync(join(ROOT, 'supabase', 'seed.sql'), 'utf8'));
  as = (sql, params = []) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [CLAIMS]);
      await tx.query('set local role authenticated');
      return tx.query(sql, params);
    });
}

await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'carga@x.com',now())`, [OWNER]);
await as(`select public.upsert_my_profile('Carga', true, 't1', 'p1')`);
const gymId = (await as(`select public.create_gym('Carga','carga','Central') as id`)).rows[0].id;
const planId = (
  await as(
    `select public.create_gym_plan($1,'Mensual',null,'month',1,'start_date',null,200000,current_date - 90) as id`,
    [gymId],
  )
).rows[0].id;

console.log('Insertando 5000 socios…');
await db.query(
  `insert into public.gym_members (gym_id, display_name, source, status)
   select $1, 'Socio ' || i, 'manual', 'active' from generate_series(1,$2) i`,
  [gymId, MEMBERS],
);

console.log('Insertando membresías…');
await db.query(
  `insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, periods_emitted)
   select $1, m.id, $2, d, d, $3 from public.gym_members m
   cross join (select (private.gym_today($1) - make_interval(months => $3))::date d) anchor
   where m.gym_id = $1`,
  [gymId, planId, PERIODS],
);

console.log('Insertando 60.000 cuotas…');
await db.query(
  `insert into public.invoices
     (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
   select ms.gym_id, ms.gym_member_id, ms.id, p,
          private.period_start(ms.anchor_date, 'month', 1, p),
          private.period_start(ms.anchor_date, 'month', 1, p + 1),
          private.period_start(ms.anchor_date, 'month', 1, p),
          200000, 'ARS',
          (select pp.id from public.gym_plan_prices pp where pp.plan_id = ms.plan_id order by pp.valid_from limit 1)
     from public.memberships ms
     cross join generate_series(0, $2 - 1) p
    where ms.gym_id = $1`,
  [gymId, PERIODS],
);

console.log('Insertando 200.000 check-ins…');
const branch = (await db.query(`select id from public.gym_branches where gym_id = $1 limit 1`, [gymId])).rows[0].id;
await db.query(
  `insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
   select $1, $2, m.id, 'manual', 'green', now() - (i || ' days')::interval
     from public.gym_members m cross join generate_series(1, $3) i
    where m.gym_id = $1`,
  [gymId, branch, CHECKINS],
);

await db.query('analyze');

const checks = [
  ['search_gym_members', `select public.search_gym_members($1,'Socio 25',null)`, [gymId]],
  ['list_debtors', `select public.list_debtors($1)`, [gymId]],
  ['report_summary', `select public.report_summary($1, current_date - 366, current_date)`, [gymId]],
];

let failed = false;
for (const [name, sql, params] of checks) {
  const { rows } = await as(`explain (analyze, buffers) ${sql}`, params);
  const text = rows.map((row) => row['QUERY PLAN']).join('\n');
  const ms = Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1] ?? NaN);
  console.log(`${name.padEnd(20)} ${ms.toFixed(1).padStart(10)} ms`);
  if (text.includes('Seq Scan on public.gym_members')) console.log('  ⚠ hay seq scan sobre gym_members');
  if (Number.isNaN(ms)) failed = true;
}

const countInvoices = async () =>
  (await db.query('select count(*)::int as n from public.invoices where gym_id=$1', [gymId])).rows[0].n;
const before = await countInvoices();
const job = await db.query(`explain (analyze, buffers) select private.job_emit_invoices()`);
const inserted = (await countInvoices()) - before;
console.log(`Cuotas nuevas: ${inserted} de ${MEMBERS} esperadas`);
if (before !== MEMBERS * PERIODS || inserted !== MEMBERS) failed = true;
const jobText = job.rows.map((row) => row['QUERY PLAN']).join('\n');
console.log(
  `${'job_emit_invoices'.padEnd(20)} ${(/Execution Time: ([\d.]+) ms/.exec(jobText)?.[1] ?? '?').padStart(10)} ms`,
);

// Referencia para interpretar los tiempos: un count(*) sobre 60.000 filas en WASM.
const base = await db.query(`explain (analyze) select count(*) from public.invoices`);
const baseText = base.rows.map((row) => row['QUERY PLAN']).join('\n');
console.log(
  `${'base count(invoices)'.padEnd(20)} ${(/Execution Time: ([\d.]+) ms/.exec(baseText)?.[1] ?? '?').padStart(10)} ms`,
);

// Recordatorio para quien lea la salida: esto es WASM, no Postgres.
if (!local) console.log('\nRecordá: PGlite no es Supabase. El veredicto de "menos de 300 ms" va con --local.');
process.exit(failed ? 1 : 0);
