-- P0 · Base de funciones por plan (20261123000001): catálogo, assert_feature y my_gym_plan.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(18);

-- 1. Catálogo.
select results_eq(
  $$ select code from public.saas_features order by sort_order $$,
  $$ values ('member_import'::text), ('scheduled_price_increases'), ('medical_clearance'), ('csv_export'),
            ('custom_branding'), ('multi_branch'), ('early_access'), ('roadmap_votes'), ('owner_report'), ('cash_alerts'), ('revenue_projection'),
            ('auto_rules'), ('chain') $$,
  'el catálogo tiene las 13 funciones (early_access y roadmap_votes desde P2, owner_report desde P3, cash_alerts desde P4, revenue_projection desde P5, auto_rules desde P6, chain desde cadenas)');
select is(
  (select count(*)::int from public.saas_plan_features where feature not in (select code from public.saas_features)),
  0, 'ninguna fila de saas_plan_features queda fuera del catálogo');
select throws_ok(
  $$ insert into public.saas_plan_features (plan_code, feature, enabled) values ('free', 'reports', true) $$,
  '23503', null, 'la FK rechaza un código fuera del catálogo');

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000121', 'fpp-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000122', 'fpp-entrena-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000123', 'fpp-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000124', 'fpp-admin@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000125', 'fpp-recep-a@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000124', 'superadmin');

\set duenoA  '{"sub":"d0000000-0000-4000-8000-000000000121","aal":"aal2","role":"authenticated"}'
\set entreA  '{"sub":"d0000000-0000-4000-8000-000000000122","aal":"aal2","role":"authenticated"}'
\set duenoB  '{"sub":"d0000000-0000-4000-8000-000000000123","aal":"aal2","role":"authenticated"}'
\set recA    '{"sub":"d0000000-0000-4000-8000-000000000125","aal":"aal2","role":"authenticated"}'
\set admin   '{"sub":"d0000000-0000-4000-8000-000000000124","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Funciones A', 'tap-funciones-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Funciones B', 'tap-funciones-b', 'Central') as gym_b \gset
reset role;
insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym_a', 'd0000000-0000-4000-8000-000000000122', 'trainer'),
  (:'gym_a', 'd0000000-0000-4000-8000-000000000125', 'reception');

-- 2. Admin: solo códigos del catálogo.
set local role authenticated;
select set_config('request.jwt.claims', :'admin', true);
select throws_ok($$ select public.admin_set_plan_feature('free', 'members', true, 'código viejo') $$,
  'P0001', 'INVALID_INPUT', 'admin_set_plan_feature rechaza un código fuera del catálogo');
select lives_ok($$ select public.admin_set_plan_feature('free', 'custom_branding', false, 'del catálogo') $$,
  'admin_set_plan_feature acepta un código del catálogo');
reset role;

-- 3. assert_feature (el alta arranca en Free: multi_branch apagada). Desde P1 Free no tiene CSV: B va en Estándar.
select throws_ok(format($$ select private.assert_feature(%L, 'multi_branch') $$, :'gym_a'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'assert_feature sin la función da FEATURE_NOT_IN_PLAN');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_b';
select lives_ok(format($$ select private.assert_feature(%L, 'csv_export') $$, :'gym_b'),
  'assert_feature con la función no falla');

-- 4. my_gym_plan.
set local role authenticated;
select set_config('request.jwt.claims', :'entreA', true);
select is(public.my_gym_plan(:'gym_a') ->> 'plan_code', 'free', 'el entrenador lee el plan de su gimnasio');
select is(public.my_gym_plan(:'gym_a') #> '{limits,branches}', '{"used": 1, "max": 1}'::jsonb,
  'Free: una sede usada de una');
select is(public.my_gym_plan(:'gym_a') #>> '{features,multi_branch,min_plan}', 'Max',
  'multi_branch: el plan más chico que la tiene es Max');
select is(public.my_gym_plan(:'gym_a') #> '{features,multi_branch,enabled}', 'false'::jsonb,
  'multi_branch apagada en Free');
select is(public.my_gym_plan(:'gym_a') #> '{limits,staff}', '{"used": 3, "max": 2}'::jsonb,
  'equipo: dueña, entrenador y recepción contra el tope de Free');
select set_config('request.jwt.claims', :'recA', true);
select is(public.my_gym_plan(:'gym_a') ->> 'plan_code', 'free', 'la recepción también lo lee');
select set_config('request.jwt.claims', :'duenoA', true);
select is(public.my_gym_plan(:'gym_a') ->> 'plan_name', 'Free', 'el dueño también lo lee');
select set_config('request.jwt.claims', :'duenoB', true);
select throws_ok(format($$ select public.my_gym_plan(%L) $$, :'gym_a'), 'P0001', 'FORBIDDEN',
  'el dueño de B no lee el plan de A');
reset role;

update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gym_a';
set local role authenticated;
select set_config('request.jwt.claims', :'entreA', true);
select is(public.my_gym_plan(:'gym_a') #> '{limits,branches,max}', 'null'::jsonb, 'Max: sedes sin tope');
select is(public.my_gym_plan(:'gym_a') #> '{features,multi_branch,enabled}', 'true'::jsonb,
  'multi_branch prendida en Max');
select is(public.my_gym_plan(:'gym_a') #> '{limits,staff}', '{"used": 3, "max": null}'::jsonb,
  'Max: equipo sin tope');
reset role;

select * from finish();
rollback;
