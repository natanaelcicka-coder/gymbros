-- Sedes adicionales solo en el plan Max (20261121000003): crear y reactivar pasan por el mismo control.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(9);

-- Lo que dejan la migración y el seed.
select results_eq(
  $$ select code, max_branches from public.saas_plans where code in ('free', 'estandar', 'plus', 'max') order by sort_order $$,
  $$ values ('free'::text, 1), ('estandar', 1), ('plus', 1), ('max', null::integer) $$,
  'max_branches: 1 en Free, Estándar y Plus; sin tope en Max');
select results_eq(
  $$ select plan_code from public.saas_plan_features where feature = 'multi_branch' and enabled order by plan_code $$,
  $$ values ('max'::text) $$,
  'multi_branch prendida solo en Max');

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000071', 'sedes@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000071","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Sede', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000071","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Sedes', 'tap-sedes-max', 'Central') as gym \gset
reset role;
select id as central from public.gym_branches where gym_id = :'gym' \gset

-- Free (el plan del alta): la segunda sede no entra.
set local role authenticated;
select throws_ok(format('select public.create_branch(%L, ''Sede 2'', null)', :'gym'), 'P0001', 'BRANCHES_NOT_IN_PLAN',
  'en Free no se crea una segunda sede activa');
select lives_ok(format('select public.update_branch(%L, ''Central renombrada'', null, true)', :'central'),
  'en Free se puede editar la sede que ya tiene');
reset role;

-- Max: entra.
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gym';
set local role authenticated;
select public.create_branch(:'gym', 'Sede 2', 'Calle 123') as sede2 \gset
reset role;
select is((select count(*)::int from public.gym_branches where gym_id = :'gym' and active), 2, 'en Max se crea la segunda sede');

-- Apagarla en Max y volver a Free: reactivarla sería sumar una sede.
set local role authenticated;
select lives_ok(format('select public.update_branch(%L, ''Sede 2'', null, false)', :'sede2'), 'en Max se apaga la sede');
reset role;
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gym';
set local role authenticated;
select throws_ok(format('select public.update_branch(%L, ''Sede 2'', null, true)', :'sede2'), 'P0001', 'BRANCHES_NOT_IN_PLAN',
  'en Free no se reactiva una segunda sede');
reset role;

-- Con la función prendida pero el tope en 1, el error es el del límite.
update public.saas_plan_features set enabled = true where plan_code = 'free' and feature = 'multi_branch';
set local role authenticated;
select throws_ok(format('select public.create_branch(%L, ''Sede 3'', null)', :'gym'), 'P0001', 'BRANCH_LIMIT_REACHED',
  'max_branches = 1 frena la segunda sede aunque el plan tenga la función');
reset role;

select is((select count(*)::int from public.gym_branches where gym_id = :'gym' and active), 1,
  'quedó una sola sede activa');

select * from finish();
rollback;
