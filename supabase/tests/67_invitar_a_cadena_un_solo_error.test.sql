-- Invitar a una cadena (20261213020002): que el gimnasio no exista, esté en Gratis, en otra cadena o cerrado da el
-- mismo {"error": "INVITE_NOT_POSSIBLE"}, así no se averigua el plan ni la cadena de un @usuario ajeno. Lo del titular (permisos,
-- su plan) sigue con su código, y el tope de 30 por hora se mantiene y cuenta también los intentos fallidos.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(11);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f6700000-0000-4000-8000-00000000000' || n)::uuid, 'inv-cad-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(1, 6) n;

\set holder '{"sub":"f6700000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'
\set ownP   '{"sub":"f6700000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}'
\set ownF   '{"sub":"f6700000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}'
\set holdX  '{"sub":"f6700000-0000-4000-8000-000000000004","aal":"aal2","role":"authenticated"}'
\set ownC   '{"sub":"f6700000-0000-4000-8000-000000000005","aal":"aal2","role":"authenticated"}'
\set extra  '{"sub":"f6700000-0000-4000-8000-000000000006","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.upsert_my_profile('Titular', true, 't1', 'p1');
select public.create_gym('Tap Inv Casa', 'tap-inv-casa', 'Central') as casa \gset
select set_config('request.jwt.claims', :'ownP', true);
select public.upsert_my_profile('Dueña Plus', true, 't1', 'p1');
select public.create_gym('Tap Inv Plus', 'tap-inv-plus', 'Central') as plus \gset
select set_config('request.jwt.claims', :'ownF', true);
select public.upsert_my_profile('Dueño Free', true, 't1', 'p1');
select public.create_gym('Tap Inv Free', 'tap-inv-free', 'Central') as free \gset
select set_config('request.jwt.claims', :'holdX', true);
select public.upsert_my_profile('Titular X', true, 't1', 'p1');
select public.create_gym('Tap Inv X', 'tap-inv-x', 'Central') as x \gset
select set_config('request.jwt.claims', :'ownC', true);
select public.upsert_my_profile('Dueño cerrado', true, 't1', 'p1');
select public.create_gym('Tap Inv Cerrado', 'tap-inv-cerrado', 'Central') as cerrado \gset
select set_config('request.jwt.claims', :'extra', true);
select public.upsert_my_profile('Ajena', true, 't1', 'p1');
reset role;

update public.gym_saas_subscriptions set plan_code = 'max', status = 'active' where gym_id in (:'casa', :'x');
update public.gym_saas_subscriptions set plan_code = 'plus', status = 'active' where gym_id in (:'plus', :'cerrado');
update public.gym_saas_subscriptions set plan_code = 'free', status = 'active' where gym_id = :'free';
update public.gyms set status = 'closed' where id = :'cerrado';

set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.create_chain(:'casa', 'Cadena Inv') as chain \gset
select set_config('request.jwt.claims', :'holdX', true);
select public.create_chain(:'x', 'Cadena X') as chain_x \gset

select set_config('request.jwt.claims', :'holder', true);
select is(public.invite_gym_to_chain(:'chain', 'tap-inv-nadie') ->> 'error', 'INVITE_NOT_POSSIBLE',
  'un @usuario que no existe');
select is(public.invite_gym_to_chain(:'chain', 'tap-inv-free') ->> 'error', 'INVITE_NOT_POSSIBLE',
  'un gimnasio en Gratis: el mismo código');
select is(public.invite_gym_to_chain(:'chain', 'tap-inv-x') ->> 'error', 'INVITE_NOT_POSSIBLE',
  'un gimnasio en otra cadena: el mismo código');
select is(public.invite_gym_to_chain(:'chain', 'tap-inv-cerrado') ->> 'error', 'INVITE_NOT_POSSIBLE',
  'un gimnasio cerrado: el mismo código');
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain', 'tap-inv-casa'), 'P0001', 'ALREADY_EXISTS',
  'el que ya está en mi cadena sigue diciendo que ya está');
select is(public.invite_gym_to_chain(:'chain', '@tap-inv-plus') ->> 'slug', 'tap-inv-plus', 'un gimnasio pago y libre se invita');

-- Lo del titular sigue específico.
select set_config('request.jwt.claims', :'extra', true);
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain', 'tap-inv-plus'), 'P0001', 'FORBIDDEN',
  'sin rol en la cadena: FORBIDDEN');
reset role;
update public.gym_saas_subscriptions set plan_code = 'plus' where gym_id = :'casa';
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain', 'tap-inv-plus'), 'P0001', 'CHAIN_NOT_IN_PLAN',
  'con el gimnasio del titular sin Max: CHAIN_NOT_IN_PLAN');
reset role;
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'casa';

-- El tope por hora: las invitaciones hechas (reinvitar también) cuentan; la 31.ª de la hora frena.
reset role;
delete from public.rate_limits where bucket = 'chain_invite:f6700000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select is((select count(public.invite_gym_to_chain(:'chain', 'tap-inv-plus')) from generate_series(1, 30))::int, 30,
  'hasta 30 por hora se invita');
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain', 'tap-inv-plus'), 'P0001', 'RATE_LIMITED',
  'la 31.ª de la hora frena');

-- Los intentos fallidos también cuentan: probar @usuarios ajenos frena en el 31.º.
reset role;
delete from public.rate_limits where bucket = 'chain_invite:f6700000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select count(public.invite_gym_to_chain(:'chain', 'tap-inv-nadie')) from generate_series(1, 30);
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain', 'tap-inv-nadie'), 'P0001', 'RATE_LIMITED',
  '30 intentos fallidos en la hora: el 31.º frena');

select * from finish();
rollback;
