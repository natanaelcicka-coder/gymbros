-- P4 · Alertas de caja (20261123000006): umbral exacto, sin repetir, descuento acumulado por cuota,
-- demora en días del gimnasio, umbrales del dueño, solo Max, aislamiento y aviso sin email.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(45);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000171', 'caja-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000172', 'caja-recep-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000173', 'caja-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000174', 'caja-dueno-c@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000175', 'caja-recep2-a@tap.test', now(), 'authenticated', 'authenticated');

\set duenoA '{"sub":"d0000000-0000-4000-8000-000000000171","aal":"aal2","role":"authenticated"}'
\set recA   '{"sub":"d0000000-0000-4000-8000-000000000172","aal":"aal2","role":"authenticated"}'
\set duenoB '{"sub":"d0000000-0000-4000-8000-000000000173","aal":"aal2","role":"authenticated"}'
\set duenoC '{"sub":"d0000000-0000-4000-8000-000000000174","aal":"aal2","role":"authenticated"}'
\set uDA d0000000-0000-4000-8000-000000000171
\set uRA d0000000-0000-4000-8000-000000000172
\set uDB d0000000-0000-4000-8000-000000000173
\set uDC d0000000-0000-4000-8000-000000000174
\set uR2 d0000000-0000-4000-8000-000000000175

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Caja A', 'tap-caja-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'recA', true);
select public.upsert_my_profile('Recepción A', true, 't1', 'p1');
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Caja B', 'tap-caja-b', 'Central') as gym_b \gset
select set_config('request.jwt.claims', :'duenoC', true);
select public.upsert_my_profile('Dueño C', true, 't1', 'p1');
select public.create_gym('Tap Caja C', 'tap-caja-c', 'Central') as gym_c \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym_a', :'uRA', 'reception');
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'gym_a', :'gym_b');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_c';

-- A: cuatro socios con una cuota cada uno (para los descuentos). B y C: un socio sin plan (para los cobros).
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym_a', 'Mensual', 'month', 1);
select id as plan_a from public.gym_plans where gym_id = :'gym_a' \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym_a', :'plan_a', 20000, current_date - 30);
insert into public.gym_members (gym_id, display_name, source, status)
select :'gym_a', 'Socio A' || n, 'manual', 'active' from generate_series(1, 4) n;
insert into public.gym_members (gym_id, display_name, source, status) values
  (:'gym_b', 'Socio B', 'manual', 'active'), (:'gym_c', 'Socio C', 'manual', 'active');
select id as soc_a from public.gym_members where gym_id = :'gym_a' and display_name = 'Socio A1' \gset
select id as soc_b from public.gym_members where gym_id = :'gym_b' \gset
select id as soc_c from public.gym_members where gym_id = :'gym_c' \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.create_membership(:'gym_a', m.id, :'plan_a', current_date) from public.gym_members m where m.gym_id = :'gym_a';
reset role;
select is((select count(*)::int from public.invoices where gym_id = :'gym_a' and amount > 0), 4, 'A tiene 4 cuotas');

-- Cobros: los de las anulaciones se registraron ayer; p_late7 y p_late8, hace 7 y 8 días.
create temp table pay (tag text primary key, id uuid not null default gen_random_uuid());
insert into pay (tag) select 'a' || n from generate_series(1, 6) n;
insert into pay (tag) values ('d1'), ('d2'), ('d3'), ('late7'), ('late8'), ('b1'), ('b2'), ('b3'), ('c1'), ('c2'), ('c3');
insert into public.payments (id, gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key, created_at)
select pay.id,
       case when tag like 'b%' then :'gym_b'::uuid when tag like 'c%' then :'gym_c'::uuid else :'gym_a'::uuid end,
       case when tag like 'b%' then :'soc_b'::uuid when tag like 'c%' then :'soc_c'::uuid else :'soc_a'::uuid end,
       1000, 'ARS', 'cash', now() - interval '1 day',
       case when tag like 'b%' then :'uDB'::uuid when tag like 'c%' then :'uDC'::uuid else :'uRA'::uuid end,
       gen_random_uuid(),
       case tag when 'late7' then now() - interval '7 days' when 'late8' then now() - interval '8 days'
                else now() - interval '1 day' end
  from pay;

-- 1. Umbral exacto: 2 anulaciones de la recepción en 7 días no alertan; la 3.ª, sí.
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '3 hours' from pay where tag = 'a1'
union all
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '2 hours' from pay where tag = 'a2';
select is(private.cash_alerts_for(:'gym_a'), 0, '2 anulaciones en 7 días: sin alerta');
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '1 hour' from pay where tag = 'a3';
select is(private.cash_alerts_for(:'gym_a'), 1, '3 anulaciones en 7 días: una alerta');
select results_eq(
  format($$ select kind, staff_user_id, source_id, metric, threshold from public.cash_alerts where gym_id = %L $$, :'gym_a'),
  format($$ values ('voids_by_staff'::text, %L::uuid, (select id from pay where tag = 'a3'), 3, 3) $$, :'uRA'),
  'la alerta marca a la recepción, su última anulación y el conteo');

-- 2. Sin repetir: sin actividad nueva no hay otra; una 4.ª anulación da una más.
select is(private.cash_alerts_for(:'gym_a'), 0, 'sin actividad nueva no se repite');
select is((select count(*)::int from public.cash_alerts where gym_id = :'gym_a'), 1, 'sigue habiendo una alerta');
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '30 minutes' from pay where tag = 'a4';
select is(private.cash_alerts_for(:'gym_a'), 1, 'la 4.ª anulación da una alerta más');
select is((select metric from public.cash_alerts where gym_id = :'gym_a' and source_id = (select id from pay where tag = 'a4')),
  4, 'la nueva alerta cuenta 4 anulaciones');

-- 3. Descuentos acumulados por cuota (la regla es "más de"), cargados por la dueña.
create temp table cuota as
select row_number() over (order by m.display_name) as n, i.id, i.amount
  from public.invoices i join public.gym_members m on m.id = i.gym_member_id
 where i.gym_id = :'gym_a' and i.amount > 0;
insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason, created_by)
select :'gym_a', c.id, x.kind, -round(c.amount * x.pct / 100, 2), 'descuento de prueba', :'uDA'
  from cuota c
  join (values (1, 'discount', 30), (2, 'discount', 31), (3, 'discount', 20), (3, 'discount', 20), (4, 'correction', 31))
       as x(n, kind, pct) on x.n = c.n;
select is(private.cash_alerts_for(:'gym_a'), 3, '31 %, dos de 20 % y una corrección de 31 %: tres alertas');
select is((select count(*)::int from public.cash_alerts where kind = 'big_discount' and source_id = (select id from cuota where n = 1)),
  0, 'un descuento del 30 % justo no alerta');
select is((select metric from public.cash_alerts where kind = 'big_discount' and source_id = (select id from cuota where n = 2)),
  31, 'un descuento del 31 % alerta');
select is((select metric from public.cash_alerts where kind = 'big_discount' and source_id = (select id from cuota where n = 3)),
  40, 'dos descuentos de 20 % en la misma cuota son un 40 %');
select is((select count(*)::int from public.cash_alerts where kind = 'big_discount' and source_id = (select id from cuota where n = 4)),
  1, 'una corrección negativa del 31 % también alerta');
select is((select array_agg(distinct staff_user_id) from public.cash_alerts where kind = 'big_discount'),
  array[:'uDA'::uuid], 'la alerta de descuento marca a quien cargó el último ajuste');
select is(private.cash_alerts_for(:'gym_a'), 0, 'una cuota alerta una sola vez');

-- 4. Demora en días del gimnasio: anulado a los 7 días no alerta; a los 8, sí (lo anula la dueña).
insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
select id, :'gym_a'::uuid, 'cobro duplicado', :'uDA'::uuid from pay where tag in ('late7', 'late8');
select is(private.cash_alerts_for(:'gym_a'), 1, 'una sola anulación tardía');
select results_eq(
  $$ select source_id, metric, threshold from public.cash_alerts where kind = 'late_void' $$,
  $$ values ((select id from pay where tag = 'late8'), 8, 7) $$,
  'alerta el anulado a los 8 días, no el de los 7');

-- 5. Umbrales del dueño.
set local role authenticated;
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 5, 7, 30, 7) $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'la recepción no cambia los umbrales');
select set_config('request.jwt.claims', :'duenoC', true);
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 5, 7, 30, 7) $$, :'gym_c'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Estándar no configura alertas de caja');
select set_config('request.jwt.claims', :'duenoB', true);
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 1, 7, 30, 7) $$, :'gym_b'),
  'P0001', 'INVALID_INPUT', 'menos de 2 anulaciones: INVALID_INPUT');
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 3, 7, 100, 7) $$, :'gym_b'),
  'P0001', 'INVALID_INPUT', 'un descuento del 100 %: INVALID_INPUT');
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 3, 7, 30, null) $$, :'gym_b'),
  'P0001', 'INVALID_INPUT', 'sin días de demora: INVALID_INPUT');
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 5, 7, 30, 7) $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'el dueño de B no cambia los umbrales de A');
select lives_ok(format($$ select public.set_cash_alert_settings(%L, 5, 7, 30, 7) $$, :'gym_b'),
  'el dueño de B pide 5 anulaciones');
reset role;
select is((select metadata from public.audit_logs where action = 'cash_alert.settings' and gym_id = :'gym_b'),
  '{"void_count": 5, "void_days": 7, "discount_percent": 30, "late_days": 7}'::jsonb,
  'la auditoría guarda solo los umbrales, sin montos');
insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
select id, :'gym_b'::uuid, 'cargado por error', :'uDB'::uuid from pay where tag like 'b%';
select is(private.cash_alerts_for(:'gym_b'), 0, 'con void_count = 5, 3 anulaciones no alertan');

-- 6. El job: solo Max, un aviso por día y por dueño, en la app y el celular, sin email.
insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
select id, :'gym_c'::uuid, 'cargado por error', :'uDC'::uuid from pay where tag like 'c%';
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '20 minutes' from pay where tag = 'a5';
select private.job_cash_alerts();
select is((select count(*)::int from public.cash_alerts where gym_id = :'gym_c'), 0, 'el job no crea alertas para Estándar');
select is((select count(*)::int from public.cash_alerts where gym_id = :'gym_a' and kind = 'voids_by_staff'), 3,
  'el job crea la alerta nueva de A');
select ok((select ok and detail ~ '^gimnasios=[0-9]+$' from public.job_runs where job = 'cash_alerts' order by id desc limit 1),
  'job_cash_alerts termina bien y el detalle solo cuenta gimnasios');
select is((select count(*)::int from public.notifications where template = 'cash_alert.v1' and user_id = :'uDA'), 1,
  'la dueña recibe el aviso en la app');
select results_eq(
  format($$ select channel from public.notification_deliveries where template = 'cash_alert.v1' and user_id = %L $$, :'uDA'),
  $$ values ('push'::text) $$, 'el aviso sale al celular y no por email');
select is((select count(*)::int from public.notifications where template = 'cash_alert.v1' and gym_id in (:'gym_b', :'gym_c')), 0,
  'sin alertas nuevas no hay aviso');
select is((select array_agg(k order by k) from public.notifications n, jsonb_object_keys(n.payload) k
            where n.template = 'cash_alert.v1'),
  array['gym_name', 'slug'], 'el aviso no trae nombres ni montos: solo el gimnasio');
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uRA'::uuid, now() - interval '10 minutes' from pay where tag = 'a6';
select private.job_cash_alerts();
select is((select count(*)::int from public.cash_alerts where gym_id = :'gym_a' and kind = 'voids_by_staff'), 4,
  'otra anulación el mismo día da otra alerta');
select is((select count(*)::int from public.notification_deliveries where template = 'cash_alert.v1'), 1,
  'pero a lo sumo un aviso por día y por dueño');

-- 7. Aislamiento: solo el dueño ve las alertas y los umbrales de su gimnasio.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select ok((select count(*) from public.cash_alerts) > 0, 'la dueña ve las alertas de A');
select set_config('request.jwt.claims', :'recA', true);
select is((select count(*)::int from public.cash_alerts), 0, 'la recepción de A no ve las alertas');
select set_config('request.jwt.claims', :'duenoB', true);
select is((select count(*)::int from public.cash_alerts), 0, 'el dueño de B no ve las alertas de A');
select is((select count(*)::int from public.gym_cash_alert_settings), 1, 'el dueño de B ve solo sus umbrales');
reset role;
select ok(not has_function_privilege('authenticated', 'private.cash_alerts_for(uuid)', 'EXECUTE'),
  'authenticated no ejecuta private.cash_alerts_for');

-- 8. La ventana se mide desde cada anulación, no desde la hora del job: 3 anulaciones en 6 días y 22 h
-- alertan aunque la primera ya quedó a más de 7 días de ahora.
insert into public.payment_voids (payment_id, gym_id, reason, voided_by, created_at)
select id, :'gym_a'::uuid, 'cargado por error', :'uR2'::uuid,
       case tag when 'd1' then now() - interval '7 days 30 minutes' when 'd2' then now() - interval '4 days'
                else now() - interval '2 hours' end
  from pay where tag in ('d1', 'd2', 'd3');
select is(private.cash_alerts_for(:'gym_a'), 1, '3 anulaciones espaciadas en menos de 7 días: una alerta');
select results_eq(
  format($$ select source_id, metric, window_days from public.cash_alerts where staff_user_id = %L $$, :'uR2'),
  $$ values ((select id from pay where tag = 'd3'), 3, 7) $$,
  'marca la última anulación, cuenta 3 y guarda la ventana con la que se midió');

-- 9. Una cuota de $1 con correcciones enormes no desborda el porcentaje ni frena las demás alertas.
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date,
                             amount, currency, plan_price_id)
select gym_id, gym_member_id, membership_id, 99, period_start, period_end, due_date, 1, currency, plan_price_id
  from public.invoices where id = (select id from cuota where n = 1)
returning id as cuota_rara \gset
insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason, created_by) values
  (:'gym_a', :'cuota_rara', 'correction', 9999999999, 'prueba', :'uDA'),
  (:'gym_a', :'cuota_rara', 'correction', -9999999999, 'prueba', :'uDA');
select is(private.cash_alerts_for(:'gym_a'), 1, 'la cuota rara da su alerta sin error');
select is((select metric from public.cash_alerts where source_id = :'cuota_rara'), 100000, 'con el porcentaje topeado');

-- 10. Beta (se prende a mano: nace fuera del beta): un Max fuera del grupo no la configura.
update public.saas_features set beta = true where code = 'cash_alerts';
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select throws_ok(format($$ select public.set_cash_alert_settings(%L, 3, 7, 30, 7) $$, :'gym_a'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'en beta, un Max fuera del grupo no configura alertas');
reset role;

select * from finish();
rollback;
