-- P6 · Avisos automáticos (20261123000009): sin repetir, tope semanal, 30 días, pausa, baja, archivo,
-- preferencia del socio, apagada sin fila, días reales, solo Max, aislamiento y el job.
-- Las reglas de A se prueban con private.auto_notices_for y un día fijo en 2030 (así el job, que usa el día
-- real, no las toca).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(64);

\set X '2030-03-10'
\set TZ 'America/Argentina/Buenos_Aires'

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000181', 'auto-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000182', 'auto-recep-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000183', 'auto-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000184', 'auto-dueno-c@tap.test', now(), 'authenticated', 'authenticated');

\set duenoA '{"sub":"d0000000-0000-4000-8000-000000000181","aal":"aal2","role":"authenticated"}'
\set recA   '{"sub":"d0000000-0000-4000-8000-000000000182","aal":"aal2","role":"authenticated"}'
\set duenoB '{"sub":"d0000000-0000-4000-8000-000000000183","aal":"aal2","role":"authenticated"}'
\set duenoC '{"sub":"d0000000-0000-4000-8000-000000000184","aal":"aal2","role":"authenticated"}'
\set uRA d0000000-0000-4000-8000-000000000182

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Auto A', 'tap-auto-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'recA', true);
select public.upsert_my_profile('Recepción A', true, 't1', 'p1');
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Auto B', 'tap-auto-b', 'Central') as gym_b \gset
select set_config('request.jwt.claims', :'duenoC', true);
select public.upsert_my_profile('Dueño C', true, 't1', 'p1');
select public.create_gym('Tap Auto C', 'tap-auto-c', 'Central') as gym_c \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym_a', :'uRA', 'reception');
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'gym_a', :'gym_b');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_c';

-- Un plan por gimnasio y las fichas. A usa el día fijo X; B y C, el día real (para el job).
insert into public.gym_plans (gym_id, name, period_unit, period_count)
select g, 'Mensual', 'month', 1 from unnest(array[:'gym_a', :'gym_b', :'gym_c']::uuid[]) g;
create temp table soc (
  tag     text primary key,
  gym     uuid not null,
  uid     uuid default gen_random_uuid(),
  name    text not null,
  created timestamptz not null,
  ms      text not null default 'active',  -- active / cancel / pause / ended / none
  src     text not null default 'manual',
  arch    boolean not null default false,
  id      uuid not null default gen_random_uuid()
);
insert into soc (tag, gym, name, created, ms, arch) values
  ('wel',    :'gym_a', 'Wanda Welcome',  ((:'X'::date - 7)   + time '12:00') at time zone :'TZ', 'active', false),
  ('real',   :'gym_a', '  Rita Real ',   ((:'X'::date - 20)  + time '12:00') at time zone :'TZ', 'active', false),
  ('old',    :'gym_a', 'Olga Vieja',     ((:'X'::date - 60)  + time '12:00') at time zone :'TZ', 'active', false),
  ('ina',    :'gym_a', 'Iván Inactivo',  ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'active', false),
  ('cancel', :'gym_a', 'Carla Baja',     ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'cancel', false),
  ('pause',  :'gym_a', 'Pablo Pausa',    ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'pause',  false),
  ('ended',  :'gym_a', 'Elsa Terminada', ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'ended',  false),
  ('arch',   :'gym_a', 'Ana Archivada',  ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'active', true),
  ('pref',   :'gym_a', 'Pedro Apagado',  ((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'active', false),
  ('nouser', :'gym_a', 'Nico Sin Cuenta',((:'X'::date - 100) + time '12:00') at time zone :'TZ', 'active', false),
  ('imp',    :'gym_a', 'Inés Importada', ((:'X'::date - 7)   + time '12:00') at time zone :'TZ', 'active', false),
  ('b',      :'gym_b', 'Beto Nuevo',     now() - interval '8 days', 'active', false),
  ('c',      :'gym_c', 'Ceci Nueva',     now() - interval '8 days', 'active', false);
update soc set uid = null where tag = 'nouser';
update soc set src = 'import' where tag = 'imp';
insert into auth.users (id, email, email_confirmed_at, aud, role)
select uid, 'auto-' || tag || '@tap.test', now(), 'authenticated', 'authenticated' from soc where uid is not null;
insert into public.gym_members (id, gym_id, user_id, display_name, source, status, created_at)
select id, gym, uid, name, src, case when arch then 'archived' else 'active' end, created from soc;
insert into public.memberships (gym_id, gym_member_id, plan_id, status, start_date, anchor_date,
                                paused_from, paused_until, cancel_effective_date, ended_at)
select s.gym, s.id, p.id, case when s.ms = 'ended' then 'ended' else 'active' end,
       (s.created at time zone :'TZ')::date, (s.created at time zone :'TZ')::date,
       case when s.ms = 'pause' then :'X'::date - 2 end, case when s.ms = 'pause' then :'X'::date + 40 end,
       case when s.ms = 'cancel' then :'X'::date + 30 end, case when s.ms = 'ended' then now() end
  from soc s join public.gym_plans p on p.gym_id = s.gym;

-- Check-ins: Iván vino por última vez hace 14 días; los que tienen algo que los excluye, hace 20.
create temp table ck (tag text, day date);
insert into ck values ('ina', :'X'::date - 30), ('ina', :'X'::date - 14),
  ('cancel', :'X'::date - 20), ('pause', :'X'::date - 20), ('ended', :'X'::date - 20),
  ('arch', :'X'::date - 20), ('pref', :'X'::date - 20), ('nouser', :'X'::date - 20);
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
select s.gym, b.id, s.id, 'manual', 'green', (ck.day + time '12:00') at time zone :'TZ'
  from ck join soc s on s.tag = ck.tag join public.gym_branches b on b.gym_id = s.gym;

-- 1. El socio apaga la motivación desde su perfil.
select json_build_object('sub', uid, 'aal', 'aal1', 'role', 'authenticated')::text as socio_pref from soc where tag = 'pref' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'socio_pref', true);
select throws_ok($$ select public.set_notification_preferences(true, true, null) $$,
  'P0001', 'INVALID_INPUT', 'la preferencia de motivación no puede ser null');
select lives_ok($$ select public.set_notification_preferences(true, true, false) $$, 'el socio apaga la motivación');
reset role;
select is((select motivation_enabled from public.notification_preferences
            where user_id = (select uid from soc where tag = 'pref')), false, 'queda guardada');

-- 2. Apagada: sin fila no sale nada; con la regla guardada pero apagada, tampoco.
select is(private.auto_notices_for(:'gym_a', :'X'), '{"inactive": 0, "welcome": 0}'::jsonb, 'sin fila no sale nada');
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select lives_ok(format($$ select public.set_auto_rule(%L, 'welcome', false, 7,
  '¡Hola {nombre}! Ya pasaron {dias} días desde que te sumaste. Vení a entrenar cuando quieras: te esperamos.') $$, :'gym_a'),
  'la dueña guarda la bienvenida apagada');
reset role;
select is(private.auto_notices_for(:'gym_a', :'X'), '{"inactive": 0, "welcome": 0}'::jsonb, 'apagada no sale nada');
select is((select count(*)::int from public.auto_notice_log), 0, 'y no queda nada en el historial');

-- 3. Validación y permisos de set_auto_rule.
set local role authenticated;
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'la recepción no configura avisos automáticos');
select set_config('request.jwt.claims', :'duenoB', true);
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'el dueño de B no configura los de A');
select set_config('request.jwt.claims', :'duenoC', true);
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_c'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Estándar no configura avisos automáticos');
select set_config('request.jwt.claims', :'duenoA', true);
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Mirá la promo en http://x.com') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un mensaje con http: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Entrá a WWW.gimnasio.com.ar') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un mensaje con www.: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'inactive', true, 14, 'Hola {nombre}, renová tu cuota en pagos-gym.com.ar') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un dominio suelto (sin http ni www): INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'inactive', true, 14, 'Hola {nombre}, mirá bit.ly/promo') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un link acortado: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Escribinos a hola@gym.com') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un mensaje con un email: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Volvé y pagá $5000 menos') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un mensaje con $: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, '<b>Hola</b> te esperamos') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'un mensaje con < o >: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, '   Hola    ') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'menos de 10 caracteres sin los espacios: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, repeat('a', 281)) $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'más de 280 caracteres: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 2, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'menos de 3 días: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 91, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'más de 90 días: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'birthday', true, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'una regla que no existe: INVALID_INPUT');
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', null, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'sin interruptor: INVALID_INPUT');
select lives_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7,
  '¡Hola {nombre}! Ya pasaron {dias} días desde que te sumaste. Vení a entrenar cuando quieras: te esperamos.') $$, :'gym_a'),
  'la dueña prende la bienvenida a los 7 días');
select lives_ok(format($$ select public.set_auto_rule(%L, 'inactive', true, 14,
  '  ¡Hola {nombre}! Hace {dias} días que no te vemos por el gimnasio. Te esperamos cuando quieras.  ') $$, :'gym_a'),
  'la dueña prende "socio que no viene" a los 14 días');
reset role;
select is((select metadata from public.audit_logs where action = 'auto_rule.update' and gym_id = :'gym_a'
              and metadata ->> 'rule' = 'inactive'),
  '{"rule": "inactive", "enabled": true, "days": 14}'::jsonb, 'la auditoría guarda regla, interruptor y días, sin el texto');
select is((select message from public.gym_auto_rules where gym_id = :'gym_a' and rule = 'inactive'),
  '¡Hola {nombre}! Hace {dias} días que no te vemos por el gimnasio. Te esperamos cuando quieras.', 'el texto se guarda sin espacios de más');

-- 4. Día X: bienvenida a Wanda (7 días) y Rita (20 días); "no viene" a Iván (14 días). Nadie más.
select is(private.auto_notices_for(:'gym_a', :'X'), '{"inactive": 1, "welcome": 2}'::jsonb,
  'día X: dos bienvenidas y un "no viene"');
select results_eq(
  format($$ select s.tag, l.rule from public.auto_notice_log l join soc s on s.id = l.gym_member_id
             where l.sent_on = %L order by s.tag $$, :'X'),
  $$ values ('ina'::text, 'inactive'::text), ('real', 'welcome'), ('wel', 'welcome') $$,
  'salen a Iván, Rita y Wanda');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'old'), 0,
  'una alta de hace 60 días no recibe la bienvenida (margen de 30 días)');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'cancel'), 0,
  'con la baja pedida a futuro no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'pause'), 0,
  'en pausa no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'ended'), 0,
  'con la membresía terminada no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'arch'), 0,
  'con la ficha archivada no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'pref'), 0,
  'con la motivación apagada no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'nouser'), 0,
  'sin cuenta en la app no sale');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'imp'), 0,
  'una ficha importada hace 7 días no recibe la bienvenida (ya entrenaba ahí)');

-- 5. Texto y canales.
select is((select payload from public.notifications where user_id = (select uid from soc where tag = 'real')),
  '{"gym_name": "Tap Auto A", "text": "¡Hola Rita! Ya pasaron 20 días desde que te sumaste. Vení a entrenar cuando quieras: te esperamos."}'::jsonb,
  'el payload trae {nombre} y {dias} reemplazados, con los días reales (20, no 7)');
select is((select payload ->> 'text' from public.notifications where user_id = (select uid from soc where tag = 'ina')),
  '¡Hola Iván! Hace 14 días que no te vemos por el gimnasio. Te esperamos cuando quieras.', '"no viene" a los 14 días justos');
select is((select template from public.notifications where user_id = (select uid from soc where tag = 'ina')),
  'auto_inactive.v1', 'la plantilla de "no viene"');
select is((select template from public.notifications where user_id = (select uid from soc where tag = 'wel')),
  'auto_welcome.v1', 'la plantilla de bienvenida');
select results_eq(
  format($$ select channel from public.notification_deliveries where user_id = %L order by channel $$,
         (select uid from soc where tag = 'wel')),
  $$ values ('email'::text), ('push') $$, 'sale por email y al celular, además de la campanita');

-- 6. Sin repetir: el mismo día otra vez no agrega nada.
select is(private.auto_notices_for(:'gym_a', :'X'), '{"inactive": 0, "welcome": 0}'::jsonb, 'el mismo día dos veces no repite');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'wel'), 1,
  'Wanda tiene un solo registro');
select is((select count(*)::int from public.notifications where user_id = (select uid from soc where tag = 'wel')), 1,
  'y un solo aviso');

-- 7. Tope semanal: Wanda aparece con un check-in viejo (X-20) y califica para "no viene".
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
select s.gym, b.id, s.id, 'manual', 'green', ((:'X'::date - 20) + time '12:00') at time zone :'TZ'
  from soc s join public.gym_branches b on b.gym_id = s.gym where s.tag = 'wel';
select is(private.auto_notices_for(:'gym_a', (:'X'::date + 3)), '{"inactive": 0, "welcome": 0}'::jsonb,
  'X+3: el tope semanal frena a Wanda (y los 30 días a Iván)');
select is(private.auto_notices_for(:'gym_a', (:'X'::date + 7)), '{"inactive": 1, "welcome": 0}'::jsonb,
  'X+7: ya pasó la semana y sale');
select is((select n.payload ->> 'text' from public.notifications n
            where n.user_id = (select uid from soc where tag = 'wel') and n.template = 'auto_inactive.v1'),
  '¡Hola Wanda! Hace 27 días que no te vemos por el gimnasio. Te esperamos cuando quieras.', 'con los días reales desde el último check-in');

-- 8. 30 días: Iván recibió "no viene" el día X; el X+10 no (aunque pasó la semana) y el X+30 sí.
select is(private.auto_notices_for(:'gym_a', (:'X'::date + 10)), '{"inactive": 0, "welcome": 0}'::jsonb,
  'X+10: "no viene" no se repite dentro de los 30 días');
select is(private.auto_notices_for(:'gym_a', (:'X'::date + 30)), '{"inactive": 1, "welcome": 0}'::jsonb,
  'X+30: sale otra vez');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id
            where s.tag = 'ina' and l.sent_on = :'X'::date + 30), 1, 'y es Iván');

-- 9. Preferencia: el recordatorio de cuota le sigue llegando a quien apagó la motivación.
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from)
select :'gym_a', id, 20000, :'X'::date - 200 from public.gym_plans where gym_id = :'gym_a';
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date,
                             amount, currency, plan_price_id)
select :'gym_a', s.id, ms.id, 0, private.gym_today(:'gym_a'), private.gym_today(:'gym_a') + 30,
       private.gym_today(:'gym_a') + 2, 20000, 'ARS', pp.id
  from soc s join public.memberships ms on ms.gym_member_id = s.id
  join public.gym_plan_prices pp on pp.gym_id = :'gym_a'
 where s.tag = 'pref';
select private.job_due_reminders();
select is((select count(*)::int from public.notifications
            where user_id = (select uid from soc where tag = 'pref') and template = 'invoice_due_soon.v1'), 1,
  'con la motivación apagada, el aviso de cuota llega igual');

-- 10. El job: B (Max) y C (Estándar, con una regla cargada a mano) tienen un socio nuevo de hace 8 días.
select is((select count(*)::int from public.auto_notice_log where gym_id <> :'gym_a'), 0,
  'las corridas de A no tocan socios de otros gimnasios');
set local role authenticated;
select set_config('request.jwt.claims', :'duenoB', true);
select lives_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Hola {nombre}, te esperamos en el gimnasio.') $$, :'gym_b'),
  'el dueño de B prende la bienvenida');
reset role;
insert into public.gym_auto_rules (gym_id, rule, enabled, days, message)
values (:'gym_c', 'welcome', true, 7, 'Hola {nombre}, te esperamos en el gimnasio.');
select private.job_auto_notices();
select ok((select ok and detail = 'inactive=0 welcome=1' from public.job_runs where job = 'auto_notices' order by id desc limit 1),
  'job_auto_notices termina bien y el detalle solo trae cantidades');
select is((select count(*)::int from public.auto_notice_log l join soc s on s.id = l.gym_member_id where s.tag = 'b'), 1,
  'el job saluda al socio nuevo de B');
select is((select count(*)::int from public.auto_notice_log where gym_id = :'gym_c'), 0, 'el job no manda nada en Estándar');
select is((select count(*)::int from public.notifications where user_id = (select uid from soc where tag = 'c')), 0,
  'el socio de C no recibe nada');

-- 11. Aislamiento y lectura.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoB', true);
select is((select count(*)::int from public.auto_notice_log where gym_id = :'gym_a'), 0, 'el dueño de B no lee el historial de A');
select is((select count(*)::int from public.gym_auto_rules), 1, 'el dueño de B ve solo su regla');
select set_config('request.jwt.claims', :'recA', true);
select ok((select count(*) from public.auto_notice_log where gym_id = :'gym_a') > 0, 'la recepción de A lee el historial (para la ficha)');
select is((select count(*)::int from public.gym_auto_rules), 0, 'la recepción no lee los textos del dueño');
reset role;
select ok(not has_function_privilege('authenticated', 'private.auto_notices_for(uuid, date)', 'EXECUTE'),
  'authenticated no ejecuta private.auto_notices_for');

-- 12. Beta (se prende a mano: nace fuera del beta): un Max fuera del grupo no configura avisos.
update public.saas_features set beta = true where code = 'auto_rules';
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select throws_ok(format($$ select public.set_auto_rule(%L, 'welcome', true, 7, 'Hola {nombre}, te esperamos.') $$, :'gym_a'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'en beta, un Max fuera del grupo no configura avisos');
reset role;

select * from finish();
rollback;
