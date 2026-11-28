-- P3 · Informe al dueño (20261123000004): mismas cifras que Reportes, solo Max, sin duplicados,
-- aislamiento, baja por dueño, sin datos personales en el payload y sin doble email los lunes.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(50);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000161', 'ida-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000162', 'ida-codueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000163', 'ida-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000164', 'ida-dueno-c@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000165', 'ida-recep-a@tap.test', now(), 'authenticated', 'authenticated');

\set duenoA   '{"sub":"d0000000-0000-4000-8000-000000000161","aal":"aal2","role":"authenticated"}'
\set coduenoA '{"sub":"d0000000-0000-4000-8000-000000000162","aal":"aal2","role":"authenticated"}'
\set duenoB   '{"sub":"d0000000-0000-4000-8000-000000000163","aal":"aal2","role":"authenticated"}'
\set duenoC   '{"sub":"d0000000-0000-4000-8000-000000000164","aal":"aal2","role":"authenticated"}'
\set recA     '{"sub":"d0000000-0000-4000-8000-000000000165","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Informe A', 'tap-informe-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'coduenoA', true);
select public.upsert_my_profile('Codueño A', true, 't1', 'p1');
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Informe B', 'tap-informe-b', 'Central') as gym_b \gset
select set_config('request.jwt.claims', :'duenoC', true);
select public.upsert_my_profile('Dueño C', true, 't1', 'p1');
select public.create_gym('Tap Informe C', 'tap-informe-c', 'Central') as gym_c \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym_a', 'd0000000-0000-4000-8000-000000000162', 'owner'),
  (:'gym_a', 'd0000000-0000-4000-8000-000000000165', 'reception');
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'gym_a', :'gym_b');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_c';

-- Un socio con plan en cada gimnasio, y cobros en la semana del informe y en la anterior.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values
  (:'gym_a', 'Mensual', 'month', 1), (:'gym_b', 'Mensual', 'month', 1), (:'gym_c', 'Mensual', 'month', 1);
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from)
select p.gym_id, p.id, 20000, current_date - 30 from public.gym_plans p where p.gym_id in (:'gym_a', :'gym_b', :'gym_c');
insert into public.gym_members (gym_id, display_name, source, status) values
  (:'gym_a', 'Socia Secreta A', 'manual', 'active'),
  (:'gym_b', 'Socio Secreto B', 'manual', 'active'),
  (:'gym_c', 'Socio Secreto C', 'manual', 'active');
select id as soc_a from public.gym_members where gym_id = :'gym_a' \gset
select id as soc_b from public.gym_members where gym_id = :'gym_b' \gset
select id as soc_c from public.gym_members where gym_id = :'gym_c' \gset
select id as plan_a from public.gym_plans where gym_id = :'gym_a' \gset
select id as plan_b from public.gym_plans where gym_id = :'gym_b' \gset
select id as plan_c from public.gym_plans where gym_id = :'gym_c' \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.create_membership(:'gym_a', :'soc_a', :'plan_a', current_date);
select set_config('request.jwt.claims', :'duenoB', true);
select public.create_membership(:'gym_b', :'soc_b', :'plan_b', current_date);
select set_config('request.jwt.claims', :'duenoC', true);
select public.create_membership(:'gym_c', :'soc_c', :'plan_c', current_date);
reset role;

insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key) values
  (:'gym_a', :'soc_a', 10000, 'ARS', 'cash', '2027-04-28 15:00-03', 'd0000000-0000-4000-8000-000000000161', gen_random_uuid()),
  (:'gym_a', :'soc_a', 5000, 'ARS', 'transfer', '2027-04-20 15:00-03', 'd0000000-0000-4000-8000-000000000161', gen_random_uuid()),
  (:'gym_a', :'soc_a', 7000, 'ARS', 'cash', '2027-05-12 15:00-03', 'd0000000-0000-4000-8000-000000000161', gen_random_uuid()),
  (:'gym_b', :'soc_b', 99999, 'ARS', 'cash', '2027-04-28 15:00-03', 'd0000000-0000-4000-8000-000000000163', gen_random_uuid()),
  (:'gym_c', :'soc_c', 3000, 'ARS', 'cash', '2027-04-28 15:00-03', 'd0000000-0000-4000-8000-000000000164', gen_random_uuid());

-- 1. Reportes y el informe salen de la misma consulta.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.report_summary(:'gym_a', '2027-04-26', '2027-05-02')::text as rs_a \gset
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format($$ select public.report_summary(%L, '2027-04-26', '2027-05-02') $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'la recepción sigue sin ver Reportes');
reset role;
select is(:'rs_a'::jsonb, private.gym_report(:'gym_a', '2027-04-26', '2027-05-02'),
  'report_summary del dueño = private.gym_report del mismo rango');
select is(:'rs_a'::jsonb ->> 'overdue_rate', '0.0', 'overdue_rate: 0 socios vencidos sobre 1 activo = 0.0');
select is(:'rs_a'::jsonb ->> 'collected', '10000.00', 'el reporte trae lo cobrado en el rango');
select ok(not has_function_privilege('authenticated', 'private.gym_report(uuid, date, date)', 'EXECUTE'),
  'authenticated no ejecuta private.gym_report');

-- 2. Baja personal: el codueño se da de baja; el de C (Estándar) también puede, sin la función.
set local role authenticated;
select set_config('request.jwt.claims', :'coduenoA', true);
select lives_ok(format($$ select public.set_owner_report_subscription(%L, false) $$, :'gym_a'),
  'el codueño se da de baja del informe');
select is((select count(*)::int from public.owner_report_optouts), 1, 'el codueño ve su baja');
select set_config('request.jwt.claims', :'duenoA', true);
select is((select count(*)::int from public.owner_report_optouts), 0, 'la dueña no ve la baja de otro');
select set_config('request.jwt.claims', :'duenoC', true);
select lives_ok(format($$ select public.set_owner_report_subscription(%L, false) $$, :'gym_c'),
  'darse de baja no exige la función del plan');
select lives_ok(format($$ select public.set_owner_report_subscription(%L, true) $$, :'gym_c'),
  'y volver a recibirlo tampoco');
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format($$ select public.set_owner_report_subscription(%L, false) $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'la recepción no se suscribe al informe');
reset role;
select is((select metadata from public.audit_logs where action = 'owner_report.optout' and gym_id = :'gym_a'),
  '{"enabled": false}'::jsonb, 'la auditoría de la baja guarda solo enabled');

-- 3. Solo Max, el lunes.
select is(private.owner_report_for(:'gym_c', '2027-05-03'), 0, 'Estándar con datos: sin informe');
select is((select count(*)::int from public.owner_report_runs where gym_id = :'gym_c'), 0, 'Estándar: sin run');
select is(private.owner_report_for(:'gym_a', '2027-05-03'), 1, 'Max el lunes: una entrega (el codueño se dio de baja)');
select results_eq(
  format($$ select frequency, period_start, period_end from public.owner_report_runs where gym_id = %L $$, :'gym_a'),
  $$ values ('weekly'::text, '2027-04-26'::date, '2027-05-02'::date) $$,
  'el run semanal cubre de lunes a domingo de la semana anterior');
select is((select figures -> 'current' from public.owner_report_runs where gym_id = :'gym_a'),
  private.gym_report(:'gym_a', '2027-04-26', '2027-05-02'), 'las cifras del informe son las de Reportes');
select is((select figures #>> '{change,collected}' from public.owner_report_runs where gym_id = :'gym_a'), '100',
  'cobrado contra la semana anterior: +100 %');
select is((select figures #> '{change,active_members}' from public.owner_report_runs where gym_id = :'gym_a'), 'null'::jsonb,
  'sin informe anterior, lo que es foto de hoy no tiene variación');
select is(private.owner_report_for(:'gym_a', '2027-05-04'), 0, 'semanal un martes, con el del lunes ya enviado: nada');

-- 4. Sin duplicados.
select is(private.owner_report_for(:'gym_a', '2027-05-03'), 0, 'el reintento del mismo día no encola nada');
select is((select count(*)::int from public.owner_report_runs where gym_id = :'gym_a'), 1, 'sigue habiendo un run');
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_report.v1' and gym_id = :'gym_a' and user_id = 'd0000000-0000-4000-8000-000000000161'),
  1, 'una sola entrega para la dueña');
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_report.v1' and user_id = 'd0000000-0000-4000-8000-000000000162'),
  0, 'el codueño dado de baja no recibe la entrega');

-- 5. Aislamiento: B tiene sus cifras y las de A no cambian.
select is(private.owner_report_for(:'gym_b', '2027-05-03'), 1, 'B recibe su informe');
select is((select figures #>> '{current,collected}' from public.owner_report_runs where gym_id = :'gym_b'), '99999.00',
  'B ve sus cobros');
select is((select figures #>> '{current,collected}' from public.owner_report_runs where gym_id = :'gym_a'), '10000.00',
  'los cobros de B no entran en el informe de A');
set local role authenticated;
select set_config('request.jwt.claims', :'duenoB', true);
select is((select count(*)::int from public.owner_report_runs where gym_id = :'gym_a'), 0, 'B no ve los informes de A');
reset role;

-- La segunda semana compara la foto de hoy contra el informe anterior.
select is(private.owner_report_for(:'gym_b', '2027-05-10'), 1, 'B, segunda semana');
select is((select figures #>> '{change,active_members}' from public.owner_report_runs
            where gym_id = :'gym_b' and period_start = '2027-05-03'), '0', 'socios activos contra el informe anterior: 0 %');

-- Cuarta auditoría: la tarea no corrió el lunes 17; el miércoles 19 sale igual el informe de esa semana.
select is(private.owner_report_for(:'gym_b', '2027-05-19'), 1, 'un miércoles sin el informe del lunes: sale el de la semana pasada');
select is((select max(period_end) from public.owner_report_runs where gym_id = :'gym_b'), '2027-05-16'::date,
  'y cubre de lunes a domingo, no los últimos 7 días');
select is(private.owner_report_for(:'gym_b', '2027-05-20'), 0, 'al día siguiente no se repite');
-- Ronda 2: un Max que se prende un jueves no recibe la semana que ya cubrió el resumen del lunes.
select is(private.owner_report_for(:'gym_b', '2027-05-27'), 0, 'un jueves sin informe de esa semana: no manda la semana vieja');

-- 6. Privacidad del payload.
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_report.v1'
              and (payload::text ~* '"(display_name|phone|email)"' or payload::text like '%Secret%')),
  0, 'el payload no trae nombres, teléfonos ni emails');

-- 7. Frecuencia: solo el dueño de un Max; mensual el día 1.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoC', true);
select throws_ok(format($$ select public.set_owner_report_frequency(%L, 'monthly') $$, :'gym_c'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Estándar no configura el informe');
select set_config('request.jwt.claims', :'duenoA', true);
select throws_ok(format($$ select public.set_owner_report_frequency(%L, 'daily') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'una frecuencia desconocida da INVALID_INPUT');
select lives_ok(format($$ select public.set_owner_report_frequency(%L, 'monthly') $$, :'gym_a'),
  'la dueña pasa el informe a mensual');
reset role;
select is((select metadata from public.audit_logs where action = 'owner_report.settings' and gym_id = :'gym_a'),
  '{"frequency": "monthly"}'::jsonb, 'la auditoría guarda solo la frecuencia');
-- Ronda 2: pasar de semanal a mensual el 28 no manda el mes anterior con la foto de hoy.
select is(private.owner_report_for(:'gym_a', '2027-05-28'), 0, 'pasa a mensual el 28: no sale el informe de abril');
select is(private.owner_report_for(:'gym_a', '2027-06-01'), 1, 'mensual el día 1 (un martes): sale');
select is((select figures #>> '{current,collected}' from public.owner_report_runs
            where gym_id = :'gym_a' and frequency = 'monthly' and period_start = '2027-05-01' and period_end = '2027-05-31'),
  '7000.00', 'el mensual cubre el mes anterior completo');

-- 8. El resumen semanal viejo no le llega a un Max con el informe prendido; con el informe apagado, sí.
select private.job_weekly_owner_summary();
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_weekly_summary.v1' and gym_id in (:'gym_a', :'gym_b')),
  0, 'Max con el informe prendido: sin resumen semanal');
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_weekly_summary.v1' and gym_id = :'gym_c'),
  1, 'Estándar: sigue el resumen semanal');
insert into public.owner_report_settings (gym_id, frequency) values (:'gym_b', 'off');
select private.job_weekly_owner_summary();
select is((select count(*)::int from public.notification_deliveries
            where template = 'owner_weekly_summary.v1' and gym_id = :'gym_b'),
  1, 'Max con el informe apagado: vuelve el resumen semanal');
select is(private.owner_report_for(:'gym_b', '2027-05-17'), 0, 'con el informe apagado no sale');

-- 9. Beta (se prende a mano: nace fuera del beta) y el job sin cifras en el detalle.
update public.saas_features set beta = true where code = 'owner_report';
select is(private.owner_report_for(:'gym_a', '2027-07-01'), 0, 'en beta, un Max fuera del grupo no lo recibe');
update public.saas_features set beta = false where code = 'owner_report';
select private.job_owner_reports();
select ok((select ok and detail ~ '^gimnasios=[0-9]+$' from public.job_runs where job = 'owner_reports' order by id desc limit 1),
  'job_owner_reports termina bien y el detalle solo cuenta gimnasios');

-- 10. Morosidad: quien terminó su plan y sigue debiendo cuenta en "N socios", no en el % de activos.
insert into public.gym_members (gym_id, display_name, source, status)
select :'gym_b', 'Ex socio B' || n, 'manual', 'active' from generate_series(1, 3) n;
insert into public.memberships (gym_id, gym_member_id, plan_id, status, start_date, anchor_date, ended_at)
select :'gym_b', m.id, :'plan_b', 'ended', current_date - 40, current_date - 40, now()
  from public.gym_members m where m.gym_id = :'gym_b' and m.display_name like 'Ex socio B%';
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date,
                             amount, currency, plan_price_id)
select :'gym_b', ms.gym_member_id, ms.id, 0, current_date - 40, current_date - 10, current_date - 10, 1000, 'ARS',
       (select pp.id from public.gym_plan_prices pp where pp.plan_id = :'plan_b')
  from public.memberships ms where ms.gym_id = :'gym_b' and ms.status = 'ended';
select is((private.gym_report(:'gym_b', current_date - 7, current_date) ->> 'overdue_members')::int, 3,
  'los 3 que terminaron el plan y deben cuentan como socios con cuotas vencidas');
select is(private.gym_report(:'gym_b', current_date - 7, current_date) ->> 'overdue_rate', '0.0',
  'pero no en el % de socios activos: no pasa del 100 %');

select * from finish();
rollback;
