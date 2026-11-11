// Test obligatorio 7 de 03 §6 (y el arreglo 11 de la auditoría) con dos conexiones reales a la vez,
// cosa que ni PGlite ni pgTAP (una sola transacción) pueden probar. Necesita Supabase local (Docker).
// Deja datos de prueba con ids nuevos en cada corrida; `supabase db reset` los borra.
// Uso: pnpm db:concurrencia
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const project = /^project_id\s*=\s*"([^"]+)"/m.exec(
  readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8'),
)[1];

/** Corre SQL en una conexión nueva; devuelve { ok, out }. */
function psql(sql) {
  return new Promise((resolve) => {
    const child = spawn('docker', [
      'exec',
      '-i',
      `supabase_db_${project}`,
      'psql',
      '-U',
      'postgres',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
    ]);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ ok: code === 0, out: out.trim() }));
    child.stdin.end(sql);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const as = (user, sql) => `begin;
select set_config('request.jwt.claims', '{"sub":"${user}","aal":"aal2","role":"authenticated"}', true);
set local role authenticated;
${sql}
commit;`;

const owner = randomUUID();
const slug = 'conc-' + owner.slice(0, 8);
const setup = await psql(`
insert into auth.users (id, email, email_confirmed_at, aud, role) values ('${owner}', '${slug}@tap.test', now(), 'authenticated', 'authenticated');
begin;
select set_config('request.jwt.claims', '{"sub":"${owner}","aal":"aal1","role":"authenticated"}', true);
set local role authenticated;
select public.upsert_my_profile('Conc', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"${owner}","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Conc', '${slug}', 'Central');
commit;
with g as (select id from public.gyms where slug = '${slug}'),
     p as (insert into public.gym_plans (gym_id, name, period_unit, period_count) select id, 'Mensual', 'month', 1 from g returning id, gym_id)
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) select gym_id, id, 30000, current_date - 60 from p;
insert into public.gym_members (gym_id, display_name, source, status)
select id, n, 'manual', 'active' from public.gyms, unnest(array['Uno', 'Dos']) n where slug = '${slug}';
select g.id || ' ' || p.id || ' ' || string_agg(m.id::text, ' ' order by m.display_name desc) || ' ' || s.plan_code
       || ' ' || coalesce(sp.max_active_members::text, 'null')
  from public.gyms g join public.gym_plans p on p.gym_id = g.id join public.gym_members m on m.gym_id = g.id
  join public.gym_saas_subscriptions s on s.gym_id = g.id join public.saas_plans sp on sp.code = s.plan_code
 where g.slug = '${slug}' group by g.id, p.id, s.plan_code, sp.max_active_members;
`);
if (!setup.ok) {
  console.error(setup.out);
  process.exit(1);
}
const [gym, plan, memberUno, memberDos, saasPlan, oldMax] = setup.out.split('\n').at(-1).split(' ');
// El código del plan SaaS está acotado por un check: se achica el plan del gimnasio a 1 y se devuelve al final.
await psql(`update public.saas_plans set max_active_members = 1 where code = '${saasPlan}'`);
const restore = () => psql(`update public.saas_plans set max_active_members = ${oldMax} where code = '${saasPlan}'`);

let failed = 0;
const check = (cond, msg, detail = '') => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}${cond ? '' : '\n     ' + detail}`);
  if (!cond) failed++;
};

// 1. Dos altas a la vez con lugar para una: la segunda espera el bloqueo y corta con PLAN_LIMIT_REACHED.
const alta = (member) =>
  psql(
    as(owner, `select public.create_membership('${gym}', '${member}', '${plan}', current_date); select pg_sleep(1);`),
  );
const [a, b] = await Promise.all([alta(memberUno), sleep(200).then(() => alta(memberDos))]).finally(restore);
check([a, b].filter((r) => r.ok).length === 1, 'dos altas simultáneas: entra una sola', `${a.out} | ${b.out}`);
check(
  [a, b].some((r) => r.out.includes('PLAN_LIMIT_REACHED')),
  'la otra corta con PLAN_LIMIT_REACHED',
  `${a.out} | ${b.out}`,
);

// 2. Anular una cuota mientras otro cobra: el cobro espera y no se imputa a la cuota anulada.
const winner = a.ok ? memberUno : memberDos;
const invoice = (
  await psql(`select id from public.invoices where gym_member_id = '${winner}' order by period_start limit 1`)
).out;
const [voided, paid] = await Promise.all([
  psql(as(owner, `select public.void_invoice('${gym}', '${invoice}', 'anulada en la prueba'); select pg_sleep(1.5);`)),
  sleep(300).then(() =>
    psql(as(owner, `select public.register_payment('${gym}', '${winner}', 30000, 'cash', now(), gen_random_uuid());`)),
  ),
]);
check(voided.ok && paid.ok, 'la anulación y el cobro terminan bien', `${voided.out} | ${paid.out}`);
const onVoided = (
  await psql(`select count(*) from public.payment_allocations pa join public.invoices i on i.id = pa.invoice_id
               where i.id = '${invoice}' and i.voided_at is not null`)
).out;
check(onVoided === '0', 'ningún peso del cobro quedó en la cuota anulada', onVoided);

process.exit(failed ? 1 : 0);
