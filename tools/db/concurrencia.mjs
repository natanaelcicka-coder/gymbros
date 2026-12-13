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
// Las RPC solo aceptan motivos con la forma de encryptField (D13): un sobre falso alcanza, nadie lo descifra.
const REASON = 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// amr: TOTP recién verificado (hora de 2100), que admin_set_platform_staff exige desde 20261213050003.
const as = (user, sql, beforeRole = '') => `begin;
${beforeRole}
select set_config('request.jwt.claims', '{"sub":"${user}","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}', true);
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
  psql(as(owner, `select public.void_invoice('${gym}', '${invoice}', '${REASON}'); select pg_sleep(1.5);`)),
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

// 3. Dos superadmins que se desactivan entre sí a la vez: uno corta y siempre queda uno activo.
const [sa1, sa2] = [randomUUID(), randomUUID()];
const others = (
  await psql(`insert into auth.users (id, email, email_confirmed_at, aud, role)
                select u, 'conc-sa-' || left(u::text, 8) || '@tap.test', now(), 'authenticated', 'authenticated'
                  from unnest(array['${sa1}', '${sa2}']::uuid[]) u;
              insert into public.platform_staff (user_id, role, active) values ('${sa1}', 'superadmin', true), ('${sa2}', 'superadmin', true);
              with o as (update public.platform_staff set active = false
                          where role = 'superadmin' and active and user_id not in ('${sa1}', '${sa2}') returning user_id)
              select 'o:' || coalesce(string_agg(user_id::text, ','), '') from o;`)
).out
  .split('\n')
  .at(-1)
  .slice(2);
const off = (me, other) =>
  psql(as(me, `select public.admin_set_platform_staff('${other}', 'superadmin', false); select pg_sleep(1);`));
const [x, y] = await Promise.all([off(sa1, sa2), sleep(200).then(() => off(sa2, sa1))]);
const left = (await psql(`select count(*) from public.platform_staff where role = 'superadmin' and active`)).out;
// Se devuelve el equipo local a como estaba y se borran los dos usuarios de la prueba.
await psql(`delete from public.platform_staff where user_id in ('${sa1}', '${sa2}');
            update public.platform_staff set active = true where user_id = any(string_to_array('${others}', ',')::uuid[]);
            delete from auth.users where id in ('${sa1}', '${sa2}');`);
check([x, y].filter((r) => r.ok).length === 1, 'dos superadmins que se desactivan a la vez: entra uno solo', `${x.out} | ${y.out}`);
check(left === '1', 'siempre queda un superadmin activo', left);

// 4. Dos cobros a la vez al mismo socio: el segundo espera, la cuota se paga una sola vez y lo que sobra queda a favor.
const other = a.ok ? memberDos : memberUno;
const joined = await psql(as(owner, `select public.create_membership('${gym}', '${other}', '${plan}', current_date);`));
// La plata no se suma en JavaScript: la deuda viaja como texto y las cuentas las hace Postgres.
const debt = (
  await psql(`select sum(balance) from public.invoice_balances where gym_member_id = '${other}' and status = 'open'`)
).out;
const pay = (key, hold = '') =>
  psql(as(owner, `select public.register_payment('${gym}', '${other}', ${debt}, 'cash', now(), '${key}');${hold}`));
// "cuotas vivas con saldo distinto de cero" + espacio + "saldo a favor del socio".
const books = async () =>
  (
    await psql(`select count(*) filter (where status <> 'void' and balance <> 0) || ' ' ||
                       (select credit from public.member_credits where gym_member_id = '${other}')
                  from public.invoice_balances where gym_member_id = '${other}'`)
  ).out;
const [c1, c2] = await Promise.all([pay(randomUUID(), ' select pg_sleep(1);'), sleep(200).then(() => pay(randomUUID()))]);
check(joined.ok && c1.ok && c2.ok, 'dos cobros simultáneos al mismo socio: entran los dos', `${joined.out} | ${c1.out} | ${c2.out}`);
const afterTwo = await books();
check(afterTwo === `0 ${debt}`, 'la cuota se paga una sola vez y el segundo cobro queda a favor', afterTwo);

// 5. Anular el pago que cubre la cuota mientras entra otro cobro: el cobro espera y la cuota queda paga con el nuevo.
// Antes se anula el cobro que quedó a favor: con saldo de sobra, un cobro que no esperara pasaría sin que se note.
const [covering, spare] = (
  await psql(`select string_agg(p.id::text, ' ' order by exists (select 1 from public.payment_allocations pa where pa.payment_id = p.id) desc)
                from public.payments p where p.gym_member_id = '${other}'`)
).out.split(' ');
await psql(as(owner, `select public.void_payment('${gym}', '${spare}', '${REASON}');`));
const [annulled, charged] = await Promise.all([
  psql(as(owner, `select public.void_payment('${gym}', '${covering}', '${REASON}'); select pg_sleep(1.5);`)),
  sleep(300).then(() => pay(randomUUID())),
]);
check(annulled.ok && charged.ok, 'anular un pago mientras entra otro cobro: terminan bien los dos', `${annulled.out} | ${charged.out}`);
const afterVoid = await books();
check(afterVoid === '0 0.00', 'la cuota queda paga con el cobro nuevo: sin deuda y sin saldo a favor', afterVoid);

// El mismo cobro dos veces a la vez (doble clic, misma clave): el segundo espera y devuelve el pago que ya entró.
const key = randomUUID();
const [d1, d2] = await Promise.all([pay(key, ' select pg_sleep(1);'), sleep(200).then(() => pay(key))]);
const sameKey = (await psql(`select count(*) from public.payments where idempotency_key = '${key}'`)).out;
check(d1.ok && d2.ok && sameKey === '1', 'el mismo cobro dos veces a la vez: queda un solo pago', `${d1.out} | ${d2.out} | ${sameKey}`);

// 6. La asignación tiene que releer el estado de la ficha después de esperar a que termine el archivo.
const fresh = async () =>
  (await psql(`insert into public.gym_members(gym_id,display_name,source)
               values ('${gym}','Prueba','manual') returning id`)).out.split('\n')[0];
const archiving = await fresh();
const [archive, assign] = await Promise.all([
  psql(as(owner, `select public.archive_gym_member('${gym}','${archiving}',null); select pg_sleep(1);`)),
  sleep(200).then(() => alta(archiving)),
]);
check(archive.ok && !assign.ok && assign.out.includes('NOT_FOUND'), 'archivar y asignar no dejan una ficha archivada con plan activo', assign.out);

// 7. Retener la ficha antes de anular obliga a que el ajuste espere sin bloquear la factura.
const adjusting = await fresh();
await psql(as(owner, `select public.create_membership('${gym}','${adjusting}','${plan}',current_date);`));
const inv = (await psql(`select id from public.invoices where gym_member_id='${adjusting}' limit 1`)).out;
const [cancel, adjust] = await Promise.all([
  psql(as(owner, `select public.void_invoice('${gym}','${inv}','${REASON}');`,
    `select id from public.gym_members where id='${adjusting}' for update; select pg_sleep(1);`)),
  sleep(200).then(() => psql(as(owner,
    `select public.add_invoice_adjustment('${gym}','${inv}','discount',-1,'${REASON}');`))),
]);
check(cancel.ok && !adjust.ok && adjust.out.includes('NOT_FOUND'), 'anular y ajustar la misma cuota no se bloquean entre sí', `${cancel.out} | ${adjust.out}`);

// 8. Dos períodos distintos que se pisan exigen confirmación incluso si se intentan emitir juntos.
const finance = randomUUID();
await psql(`insert into auth.users(id,email,email_confirmed_at,aud,role) values ('${finance}','${finance}@tap.test',now(),'authenticated','authenticated');
            insert into public.platform_staff(user_id,role) values ('${finance}','finance')`);
const issue = (offset) => psql(as(finance,
  `select public.admin_issue_saas_invoice('${gym}',current_date+${offset},current_date+30,current_date+10,1000);
   select pg_sleep(0.7);`));
const issues = await Promise.all([issue(0),issue(1)]);
check(issues.filter((r) => r.ok).length === 1 && issues.some((r) => r.out.includes('INVOICE_OVERLAP')),
  'dos emisiones simultáneas con cruce: se confirma una sola', issues.map((r) => r.out).join(' | '));

process.exit(failed ? 1 : 0);
