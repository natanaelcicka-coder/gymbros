-- Editar planes (20261204000001): nombre y descripción siempre, duración solo sin socios; el precio desde hoy se agrega.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(12);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f3200000-0000-4000-8000-000000000001', 'dueno-editar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3200000-0000-4000-8000-000000000002', 'recepcion-editar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3200000-0000-4000-8000-000000000003', 'otro-editar@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Editar', 'tap-editar-planes', 'Central') as gym \gset
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Editar Otro', 'tap-editar-otro', 'Central') as gym_b \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f3200000-0000-4000-8000-000000000002', 'reception');
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 12)
returning id as usado \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Nuevo', 'month', 12)
returning id as libre \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'usado', 50000, :'today'::date - 40), (:'gym', :'libre', 50000, :'today'::date - 40);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Socia', 'manual', 'active')
returning id as socia \gset

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_membership(:'gym', :'socia', :'usado', :'today'::date) as ms \gset

-- Permisos: solo el dueño de ese gimnasio.
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.edit_gym_plan(%L, %L, %L, null, %L, 1)', :'gym', :'libre', 'X', 'month'),
  'P0001', 'FORBIDDEN', 'recepción no edita planes');
select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.edit_gym_plan(%L, %L, %L, null, %L, 1)', :'gym_b', :'libre', 'X', 'month'),
  'P0001', 'NOT_FOUND', 'otro gimnasio no alcanza el plan');

select set_config('request.jwt.claims', '{"sub":"f3200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
-- Plan con socios: el nombre y la descripción cambian, la duración no.
select lives_ok(format('select public.edit_gym_plan(%L, %L, %L, %L, %L, 12)', :'gym', :'usado', ' Anual ', 'Doce meses', 'month'),
  'con socios se puede renombrar');
select throws_ok(format('select public.edit_gym_plan(%L, %L, %L, null, %L, 1)', :'gym', :'usado', 'Anual', 'month'),
  'P0001', 'PLAN_PERIOD_IN_USE', 'con socios no cambia la duración');
-- Plan sin socios: cambia la duración.
select lives_ok(format('select public.edit_gym_plan(%L, %L, %L, %L, %L, 1)', :'gym', :'libre', 'Mensual', '', 'month'),
  'sin socios cambia la duración');
select throws_ok(format('select public.edit_gym_plan(%L, %L, %L, null, %L, 0)', :'gym', :'libre', 'Mensual', 'month'),
  'P0001', 'INVALID_INPUT', 'duración fuera de rango');

-- Precio desde hoy (cualquier plan). Los precios no se editan: un segundo cambio el mismo día se rechaza.
select lives_ok(format('select public.set_plan_price(%L, %L, 45000, %L)', :'gym', :'libre', :'today'), 'precio desde hoy');
select throws_ok(format('select public.set_plan_price(%L, %L, 40000, %L)', :'gym', :'libre', :'today'),
  'P0001', 'ALREADY_EXISTS', 'un segundo precio el mismo día se rechaza');
reset role;

select is((select name || '|' || description from public.gym_plans where id = :'usado'), 'Anual|Doce meses',
  'nombre sin espacios de más y descripción guardada');
select is((select period_unit || ':' || period_count || '|' || coalesce(description, 'null') from public.gym_plans where id = :'libre'),
  'month:1|null', 'la duración cambió y la descripción vacía queda en null');
select is((select count(*)::int from public.gym_plan_prices where plan_id = :'libre' and valid_from = :'today'), 1,
  'queda un solo precio para hoy');
select is((select amount from public.gym_plan_prices where plan_id = :'libre' and valid_from = :'today'), 45000.00::numeric(12,2),
  'queda el primer precio de hoy');

select * from finish();
rollback;
