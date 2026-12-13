-- P2 · Acceso anticipado y votos (20261123000003): funciones en beta, grupo beta, votos por trimestre
-- y las RPC de la Admin (solo conteos).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(42);

-- El test supone el roadmap vacío: una base usada (por ejemplo después de los e2e) trae opciones y votos.
delete from public.roadmap_votes;
delete from public.roadmap_options;

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000151', 'aav-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000152', 'aav-recep-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000153', 'aav-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000154', 'aav-dueno-c@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000155', 'aav-admin@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000156', 'aav-soporte@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000157', 'aav-lectura@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('d0000000-0000-4000-8000-000000000155', 'superadmin'),
  ('d0000000-0000-4000-8000-000000000156', 'support'),
  ('d0000000-0000-4000-8000-000000000157', 'readonly');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set duenoA  '{"sub":"d0000000-0000-4000-8000-000000000151","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set recA    '{"sub":"d0000000-0000-4000-8000-000000000152","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set duenoB  '{"sub":"d0000000-0000-4000-8000-000000000153","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set duenoC  '{"sub":"d0000000-0000-4000-8000-000000000154","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set admin   '{"sub":"d0000000-0000-4000-8000-000000000155","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set admin1  '{"sub":"d0000000-0000-4000-8000-000000000155","aal":"aal1","role":"authenticated"}'
\set soporte '{"sub":"d0000000-0000-4000-8000-000000000156","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set lectura '{"sub":"d0000000-0000-4000-8000-000000000157","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Votos A', 'tap-votos-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Votos B', 'tap-votos-b', 'Central') as gym_b \gset
select set_config('request.jwt.claims', :'duenoC', true);
select public.upsert_my_profile('Dueño C', true, 't1', 'p1');
select public.create_gym('Tap Votos C', 'tap-votos-c', 'Central') as gym_c \gset
reset role;
insert into public.gym_staff (gym_id, user_id, role) values (:'gym_a', 'd0000000-0000-4000-8000-000000000152', 'reception');
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'gym_a', :'gym_b');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_c';

-- Función de prueba (no es una del catálogo real), incluida en Estándar y Max.
insert into public.saas_features (code, label, sort_order) values ('tap_beta', 'Función de prueba', 999);
insert into public.saas_plan_features (plan_code, feature, enabled) values ('estandar', 'tap_beta', true), ('max', 'tap_beta', true);

-- 1. Nada nace en beta en P2 (decisión del dueño: prelanzamiento).
select is((select count(*)::int from public.saas_features where beta), 0, 'ninguna función del catálogo arranca en beta');

-- 2. Grupo beta: A y C (C es Estándar) entran; B (Max) no.
set local role authenticated;
select set_config('request.jwt.claims', :'admin1', true);
select throws_ok(format($$ select public.admin_set_early_access(%L, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym_a'),
  'P0001', 'MFA_REQUIRED', 'admin_set_early_access sin aal2 da MFA_REQUIRED');
select set_config('request.jwt.claims', :'lectura', true);
select throws_ok(format($$ select public.admin_set_early_access(%L, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym_a'),
  'P0001', 'FORBIDDEN', 'el rol de solo lectura no marca el grupo beta');
select set_config('request.jwt.claims', :'admin', true);
select throws_ok(format($$ select public.admin_set_early_access(%L, true, 'abc') $$, :'gym_a'),
  'P0001', 'INVALID_INPUT', 'el motivo en claro se rechaza (llega cifrado, D13)');
select lives_ok(format($$ select public.admin_set_early_access(%L, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym_a'),
  'el superadmin marca a A en el grupo beta');
select set_config('request.jwt.claims', :'soporte', true);
select lives_ok(format($$ select public.admin_set_early_access(%L, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym_c'),
  'soporte también marca el grupo beta');
select set_config('request.jwt.claims', :'admin', true);
select is(public.admin_gym_detail(:'gym_a') -> 'early_access', 'true'::jsonb, 'admin_gym_detail muestra el grupo beta');
select set_config('request.jwt.claims', :'soporte', true);
select throws_ok($$ select public.admin_set_feature_beta('tap_beta', true, 'a prueba') $$,
  'P0001', 'FORBIDDEN', 'solo un superadmin pone una función en beta');
select set_config('request.jwt.claims', :'admin', true);
select lives_ok($$ select public.admin_set_feature_beta('tap_beta', true, 'a prueba con el grupo') $$,
  'el superadmin pone la función en beta');
select throws_ok($$ select public.admin_set_feature_beta('no_existe', true, 'a prueba') $$,
  'P0001', 'NOT_FOUND', 'una función fuera del catálogo da NOT_FOUND');
reset role;

select is((select metadata from public.audit_logs where action = 'admin.early_access' and gym_id = :'gym_a'),
  '{"enabled": true}'::jsonb, 'la auditoría del grupo beta guarda solo enabled');

-- 3. Beta: solo los Max del grupo.
select is(private.gym_has_feature(:'gym_b', 'tap_beta'), false, 'Max sin early_access: la función en beta no está');
select is(private.gym_has_feature(:'gym_a', 'tap_beta'), true, 'Max con early_access: la función en beta está');
select is(private.gym_has_feature(:'gym_c', 'tap_beta'), false, 'Estándar con early_access: no vale (su plan no lo incluye)');
select is(private.gym_has_feature(:'gym_a', 'no_existe'), false, 'un código fuera del catálogo da false');

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select is(public.my_gym_plan(:'gym_a') #> '{features,tap_beta}',
  '{"enabled": true, "label": "Función de prueba", "beta": true, "min_plan": "Estándar"}'::jsonb,
  'my_gym_plan marca la función como beta');
select is(public.my_gym_plan(:'gym_a') -> 'early_access', 'true'::jsonb, 'A: early_access efectivo');
select set_config('request.jwt.claims', :'duenoC', true);
select is(public.my_gym_plan(:'gym_c') -> 'early_access', 'false'::jsonb,
  'C: early_access guardado pero sin efecto fuera de Max');

-- Sacar el beta vuelve a la regla del plan.
select set_config('request.jwt.claims', :'admin', true);
select public.admin_set_feature_beta('tap_beta', false, 'abierta a todos');
reset role;
select is(private.gym_has_feature(:'gym_b', 'tap_beta'), true, 'sin beta: Max sin el grupo la tiene');
select is(private.gym_has_feature(:'gym_c', 'tap_beta'), true, 'sin beta: Estándar la tiene por su plan');

-- 4. Opciones de la Admin.
set local role authenticated;
select set_config('request.jwt.claims', :'soporte', true);
select throws_ok($$ select public.admin_save_roadmap_option(null, 'Idea', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$,
  'P0001', 'FORBIDDEN', 'solo un superadmin carga opciones');
select set_config('request.jwt.claims', :'admin', true);
select public.admin_save_roadmap_option(null, 'Opción uno', 'Primera', true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') as o1 \gset
select public.admin_save_roadmap_option(null, 'Opción dos', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') as o2 \gset
select public.admin_save_roadmap_option(null, 'Opción tres', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') as o3 \gset
select public.admin_save_roadmap_option(null, 'Opción cuatro', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') as o4 \gset
select public.admin_save_roadmap_option(null, 'Opción vieja', null, false, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') as o0 \gset
select throws_ok($$ select public.admin_save_roadmap_option(null, 'ab', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$,
  'P0001', 'INVALID_INPUT', 'un título de menos de 3 caracteres no entra');

-- 5. Votos.
select set_config('request.jwt.claims', :'duenoC', true);
select throws_ok(format($$ select public.cast_roadmap_vote(%L, %L) $$, :'gym_c', :'o1'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Estándar no vota');
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format($$ select public.cast_roadmap_vote(%L, %L) $$, :'gym_a', :'o1'),
  'P0001', 'FORBIDDEN', 'la recepción de A no vota');
select set_config('request.jwt.claims', :'duenoA', true);
select results_eq($$ select title from public.roadmap_options order by sort_order $$,
  $$ values ('Opción uno'::text), ('Opción dos'), ('Opción tres'), ('Opción cuatro') $$,
  'el dueño ve solo las opciones activas');
select throws_ok(format($$ select public.cast_roadmap_vote(%L, %L) $$, :'gym_a', :'o0'),
  'P0001', 'NOT_FOUND', 'una opción inactiva no se vota');
select is(public.cast_roadmap_vote(:'gym_a', :'o1'), 2, 'primer voto: quedan 2');
select is(public.cast_roadmap_vote(:'gym_a', :'o2'), 1, 'segundo voto: queda 1');
select is(public.cast_roadmap_vote(:'gym_a', :'o3'), 0, 'tercer voto: cierra el trimestre');
select throws_ok(format($$ select public.cast_roadmap_vote(%L, %L) $$, :'gym_a', :'o4'),
  'P0001', 'VOTES_EXHAUSTED', 'el cuarto voto da VOTES_EXHAUSTED');
select throws_ok(format($$ select public.cast_roadmap_vote(%L, %L) $$, :'gym_a', :'o1'),
  'P0001', 'ALREADY_VOTED', 'repetir la opción da ALREADY_VOTED');
select set_config('request.jwt.claims', :'duenoB', true);
select is(public.cast_roadmap_vote(:'gym_b', :'o1'), 2, 'B vota con sus propios 3 votos');
select is((select count(*)::int from public.roadmap_votes), 1, 'el dueño de B ve solo su voto');
select is((select count(*)::int from public.roadmap_votes where gym_id = :'gym_a'), 0, 'el dueño de B no ve los votos de A');
select set_config('request.jwt.claims', :'recA', true);
select is((select count(*)::int from public.roadmap_votes), 0, 'la recepción no ve los votos');
reset role;
select is((select metadata from public.audit_logs where action = 'roadmap.vote' and gym_id = :'gym_b'),
  jsonb_build_object('quarter', to_char(private.gym_today(:'gym_b'), 'YYYY"-Q"Q')),
  'la auditoría del voto guarda solo el trimestre');

-- 6. Resultados: solo conteos.
set local role authenticated;
select set_config('request.jwt.claims', :'soporte', true);
select results_eq($$ select title, active, votes from public.admin_roadmap_results() $$,
  $$ values ('Opción uno'::text, true, 2), ('Opción dos', true, 1), ('Opción tres', true, 1),
            ('Opción cuatro', true, 0), ('Opción vieja', false, 0) $$,
  'admin_roadmap_results cuenta los votos del trimestre');
select is((select sum(votes)::int from public.admin_roadmap_results('2020-Q1')), 0, 'otro trimestre arranca en cero');
select throws_ok($$ select * from public.admin_roadmap_results('2026-5') $$,
  'P0001', 'INVALID_INPUT', 'un trimestre mal escrito da INVALID_INPUT');
select set_config('request.jwt.claims', :'duenoA', true);
select throws_ok($$ select * from public.admin_roadmap_results() $$, 'P0001', 'FORBIDDEN', 'un dueño no ve los resultados');

-- 7. Hasta 8 opciones activas.
select set_config('request.jwt.claims', :'admin', true);
select public.admin_save_roadmap_option(null, 'Opción ' || n, null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') from generate_series(5, 8) n;
select throws_ok($$ select public.admin_save_roadmap_option(null, 'Opción nueve', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$,
  'P0001', 'ROADMAP_FULL', 'la 9.ª opción activa da ROADMAP_FULL');
select throws_ok(format($$ select public.admin_save_roadmap_option(%L, 'Opción vieja', null, true, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'o0'),
  'P0001', 'ROADMAP_FULL', 'reactivar una 9.ª también da ROADMAP_FULL');
reset role;

select * from finish();
rollback;
