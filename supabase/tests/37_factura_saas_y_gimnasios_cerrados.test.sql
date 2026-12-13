-- Auditoría 3 (20261208000004 y 20261208000005): la factura de GymBrOS sin monto no cruza un cambio de plan ni una
-- prueba, y un gimnasio cerrado deja de sumar al ingreso mensual, a "al límite", a "en cortesía" y al lugar Gratis.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(21);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f3700000-0000-4000-8000-000000000001', 'saas-max@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3700000-0000-4000-8000-000000000002', 'saas-free@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3700000-0000-4000-8000-000000000003', 'saas-cierre@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3700000-0000-4000-8000-000000000004', 'saas-cortesia@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3700000-0000-4000-8000-000000000005', 'saas-finanzas@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3700000-0000-4000-8000-000000000006', 'saas-super@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('f3700000-0000-4000-8000-000000000005', 'finance'),
  ('f3700000-0000-4000-8000-000000000006', 'superadmin');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set o_max  '{"sub":"f3700000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set o_free '{"sub":"f3700000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set o_cie  '{"sub":"f3700000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set o_ct   '{"sub":"f3700000-0000-4000-8000-000000000004","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set fin    '{"sub":"f3700000-0000-4000-8000-000000000005","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sup    '{"sub":"f3700000-0000-4000-8000-000000000006","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

set local role authenticated;
select set_config('request.jwt.claims', :'o_max', true);
select public.upsert_my_profile('Dueña Max', true, 't1', 'p1');
select public.create_gym('Tap Saas Max', 'tap-saas-max', 'Central') as g_max \gset
select set_config('request.jwt.claims', :'o_free', true);
select public.upsert_my_profile('Dueño Free', true, 't1', 'p1');
select public.create_gym('Tap Saas Free', 'tap-saas-free', 'Central') as g_free \gset
select set_config('request.jwt.claims', :'o_cie', true);
select public.upsert_my_profile('Dueña Cierre', true, 't1', 'p1');
select public.create_gym('Tap Saas Cierre', 'tap-saas-cierre', 'Central') as g_cie \gset
select set_config('request.jwt.claims', :'o_ct', true);
select public.upsert_my_profile('Dueño Cortesía', true, 't1', 'p1');
select public.create_gym('Tap Saas Cortesia', 'tap-saas-cortesia', 'Central') as g_ct \gset
select set_config('request.jwt.claims', :'sup', true);
select public.admin_create_promo_code('SAAS-MAX30', 'free_days', 'max', 30, null, null, null, null, null);
reset role;
select private.gym_today(:'g_max') as today \gset
select monthly_price as p_estandar from public.saas_plans where code = 'estandar' \gset
select monthly_price as p_max from public.saas_plans where code = 'max' \gset
-- Los dos primeros vienen de hace dos meses: uno paga Max y el otro está en Gratis.
update public.gym_saas_subscriptions set plan_code = 'max', current_period_start = :'today'::date - 60 where gym_id = :'g_max';
update public.gym_saas_subscriptions set current_period_start = :'today'::date - 60 where gym_id = :'g_free';
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'g_cie';
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'g_ct';

-- #4. El Max baja a Estándar hoy desde la Admin: el mes pasado ya no sale con el precio de Estándar.
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select lives_ok(format($$ select public.admin_change_gym_plan(%L, 'max', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'g_max'),
  'la Admin confirma el mismo plan');
reset role;
select is((select current_period_start from public.gym_saas_subscriptions where gym_id = :'g_max'), :'today'::date - 60,
  'poner el mismo plan no arranca el período de nuevo');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'g_max', 'estandar', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') ->> 'plan_code', 'estandar',
  'la Admin lo baja a Estándar hoy');
reset role;
select is((select current_period_start from public.gym_saas_subscriptions where gym_id = :'g_max'), :'today'::date,
  'cambiar de plan fuera de la prueba arranca el período hoy');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g_max', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'el mes pasado no se emite sin monto');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g_max', :'today'::date - 10, :'today'::date + 20, :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'ni un período partido por el cambio');
select (public.admin_issue_saas_invoice(:'g_max', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5, :'p_max')) ->> 'invoice_id' as inv_hand \gset
select (public.admin_issue_saas_invoice(:'g_max', :'today', :'today'::date + 30, :'today'::date + 10)) ->> 'invoice_id' as inv_new \gset
reset role;
select is((select amount from public.saas_invoices where id = :'inv_hand'), :'p_max'::numeric(12,2),
  'con el monto escrito a mano el mes pasado sí se emite');
select is((select plan_code || ':' || amount from public.saas_invoices where id = :'inv_new'), 'estandar:' || :'p_estandar',
  'el período que arranca con el plan nuevo sale solo y con el precio de Estándar');

-- #4. Un Free canjea hoy 30 días de Max: ni el mes pasado ni la prueba se facturan como Max.
set local role authenticated;
select set_config('request.jwt.claims', :'o_free', true);
select is(public.redeem_promo_code(:'g_free', 'SAAS-MAX30') ->> 'plan_code', 'max', 'el Free canjea 30 días de Max');
reset role;
select is((select status || ':' || current_period_start from public.gym_saas_subscriptions where gym_id = :'g_free'),
  'trialing:' || :'today', 'el canje arranca el período hoy');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g_free', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'el mes pasado no sale como Max');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g_free', :'today', :'today'::date + 30, :'today'::date + 10),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'en prueba tampoco se factura sin monto el mes que corre');
select lives_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 0)', :'g_free', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5),
  'con el monto escrito (acá 0) sí se emite');

-- #15. Suspender no cambia el ingreso mensual; cerrar lo baja justo el precio del gimnasio.
select set_config('request.jwt.claims', :'sup', true);
select public.admin_overview() ->> 'mrr' as mrr0 \gset
select public.admin_set_gym_status(:'g_cie', 'suspended', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is(public.admin_overview() ->> 'mrr', :'mrr0', 'un suspendido sigue sumando al ingreso mensual');
select public.admin_set_gym_status(:'g_cie', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is(:'mrr0'::numeric - (public.admin_overview() ->> 'mrr')::numeric, :'p_max'::numeric,
  'cerrar un Max baja el ingreso mensual justo su precio');

-- #15. En cortesía: cerrarlo lo saca del contador.
select is(public.admin_set_gym_courtesy(:'g_ct', :'today'::date + 10) ->> 'plan_name', 'Max', 'le da la cortesía');
select public.admin_overview() ->> 'gyms_in_courtesy' as ct0 \gset
select public.admin_set_gym_status(:'g_ct', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is((public.admin_overview() ->> 'gyms_in_courtesy')::int, :'ct0'::int - 1, 'cerrado ya no cuenta en cortesía');
reset role;

-- #15. Al límite: con Estándar bajado a 1 socio, el gimnasio del caso #4 queda al límite; cerrado ya no cuenta.
update public.saas_plans set max_active_members = 1 where code = 'estandar';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'g_max', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_members (gym_id, display_name, source) values (:'g_max', 'Uno', 'manual') returning id as m1 \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'g_max', :'m1', :'plan', :'today', :'today');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_overview() ->> 'gyms_at_limit' as at0 \gset
select public.admin_set_gym_status(:'g_max', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is((public.admin_overview() ->> 'gyms_at_limit')::int, :'at0'::int - 1, 'cerrado ya no cuenta como al límite');
reset role;

-- #15. El lugar Gratis: el gimnasio en prueba lo ocupa aunque esté suspendido; cerrado, lo libera.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_set_gym_status(:'g_free', 'suspended', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select set_config('request.jwt.claims', :'o_free', true);
select throws_ok($$ select public.create_gym('Tap Saas Free B', 'tap-saas-free-b', 'Central') $$,
  'P0001', 'FREE_PLAN_ALREADY_USED', 'con el gimnasio suspendido no crea otro en Gratis');
select set_config('request.jwt.claims', :'sup', true);
select public.admin_set_gym_status(:'g_free', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select set_config('request.jwt.claims', :'o_free', true);
select lives_ok($$ select public.create_gym('Tap Saas Free B', 'tap-saas-free-b', 'Central') $$,
  'con el gimnasio cerrado vuelve a empezar en Gratis');
reset role;
select is((select s.plan_code || ':' || s.status from public.gyms g join public.gym_saas_subscriptions s on s.gym_id = g.id
            where g.slug = 'tap-saas-free-b'), 'free:active', 'el gimnasio nuevo arranca en Gratis');

select * from finish();
rollback;
