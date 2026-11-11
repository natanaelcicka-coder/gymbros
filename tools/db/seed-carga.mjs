// Seed de carga para T54: 1 gimnasio con 5000 socios, 60.000 cuotas y 200.000 check-ins,
// más EXPLAIN ANALYZE de las consultas del plan. Corre en PGlite (sin Docker).
//
// OJO: los tiempos de PGlite (WASM, un solo hilo) NO son los de Supabase. Sirven para
// ver el plan (¿usa índices?) y detectar consultas que explotan; el veredicto de los
// 300 ms hay que darlo sobre Postgres real.
//
// Uso: pnpm db:carga
import { PGlite } from '@electric-sql/pglite';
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

const db = new PGlite();
await db.exec(readFileSync(join(DOCS_SQL, 'prueba-rapida', 'stubs.sql'), 'utf8'));
for (const file of readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql') && !f.includes('cron_storage') && !f.endsWith('_storage.sql'))
  .sort()) {
  await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
}
await db.exec(readFileSync(join(ROOT, 'supabase', 'seed.sql'), 'utf8'));

async function as(sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: OWNER, aal: 'aal2', role: 'authenticated' }),
    ]);
    await tx.query('set local role authenticated');
    return tx.query(sql, params);
  });
}

await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'carga@x.com',now())`, [OWNER]);
await as(`select public.upsert_my_profile('Carga', true, 't1', 'p1')`);
const gymId = (await as(`select public.create_gym('Carga','carga','Central') as id`)).rows[0].id;
const planId = (
  await as(
    `select public.create_gym_plan($1,'Mensual',null,'month',1,'start_date',null,1000,current_date - 90) as id`,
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
  `insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
   select $1, m.id, $2, current_date - 90, current_date - 90 from public.gym_members m where m.gym_id = $1`,
  [gymId, planId],
);

console.log('Insertando 60.000 cuotas…');
await db.query(
  `insert into public.invoices
     (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
   select ms.gym_id, ms.gym_member_id, ms.id, p,
          (date '2025-01-01' + (p || ' months')::interval)::date,
          (date '2025-01-01' + ((p + 1) || ' months')::interval - interval '1 day')::date,
          (date '2025-01-01' + (p || ' months')::interval + interval '9 days')::date,
          1000, 'ARS',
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
  ['report_summary', `select public.report_summary($1, date '2025-01-01', date '2025-12-31')`, [gymId]],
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

const job = await db.query(`explain (analyze, buffers) select private.job_emit_invoices()`);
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
console.log('\nRecordá: PGlite no es Supabase. El veredicto de "menos de 300 ms" va sobre Postgres real.');
process.exit(failed ? 1 : 0);
