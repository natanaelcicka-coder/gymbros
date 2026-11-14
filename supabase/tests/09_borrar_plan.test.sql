-- Borrar un plan del gimnasio (20261122000003): solo si nunca lo usó un socio; si no, se desactiva.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000091', 'borrar-plan@tap.test', now(), 'authenticated', 'authenticated'),
       ('d0000000-0000-4000-8000-000000000092', 'otro-dueno@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000091","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Bruno', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000091","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Borrar Plan', 'tap-borrar-plan', 'Central') as gym \gset
select public.create_gym_plan(:'gym', 'Sin usar', null, 'month', 1, 'start_date', null, 20000, current_date) as unused \gset
select public.create_gym_plan(:'gym', 'Usado', null, 'month', 1, 'start_date', null, 30000, current_date) as used \gset
reset role;

insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Socia', 'manual', 'active')
returning id as member \gset

set local role authenticated;
select public.create_membership(:'gym', :'member', :'used', current_date);

-- Otro usuario (aunque tenga MFA) no puede borrar planes de este gimnasio.
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000092","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.delete_gym_plan(%L, %L)', :'gym', :'unused'), 'P0001', 'FORBIDDEN',
  'un extraño no borra planes ajenos');

select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000091","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.delete_gym_plan(%L, %L)', :'gym', :'used'), 'P0001', 'PLAN_IN_USE',
  'un plan con socios no se borra');
select lives_ok(format('select public.delete_gym_plan(%L, %L)', :'gym', :'unused'), 'el dueño borra un plan sin usar');
select is((select count(*)::int from public.gym_plans where id = :'unused'), 0, 'el plan ya no está');
select is((select count(*)::int from public.gym_plan_prices where plan_id = :'unused'), 0, 'sus precios tampoco');
select throws_ok(format('select public.delete_gym_plan(%L, %L)', :'gym', :'unused'), 'P0001', 'NOT_FOUND',
  'borrarlo dos veces avisa que no existe');

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(format('select public.delete_gym_plan(%L, %L)', :'gym', :'used'), '42501', null,
  'anon no puede ejecutarla');

select * from finish();
rollback;
