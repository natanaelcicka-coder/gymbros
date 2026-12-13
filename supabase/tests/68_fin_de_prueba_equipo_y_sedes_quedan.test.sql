-- Fin de la prueba (20261213020003): un Max en prueba con 7 de equipo y 3 sedes pasa a Estándar. El equipo y las
-- sedes quedan, pero no se invita a nadie ni se suma (o reactiva) una sede mientras esté por encima del tope. Sacar
-- gente y desactivar sedes se puede. Fuera de la prueba, bajar a un plan que no alcanza sigue frenando.
-- Si la prueba vence sola (el job la deja en Gratis con lo de más), subir a Estándar tampoco frena: no es una bajada.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(16);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f6800000-0000-4000-8000-00000000000' || n)::uuid, 'fin-prueba-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(0, 7) n;

\set owner '{"sub":"f6800000-0000-4000-8000-000000000000","aal":"aal2","role":"authenticated"}'
\set nuevo '{"sub":"f6800000-0000-4000-8000-000000000007","aal":"aal1","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select public.create_gym('Tap Fin Prueba', 'tap-fin-prueba', 'Central') as gym \gset
select set_config('request.jwt.claims', :'nuevo', true);
select public.upsert_my_profile('Nuevo', true, 't1', 'p1');
reset role;

update public.gym_saas_subscriptions set plan_code = 'max', status = 'trialing', trial_ends_on = current_date + 3
 where gym_id = :'gym';
select private.sha256_hex('fin-prueba-7@tap.test') as sha_nuevo \gset
select private.sha256_hex('otro@tap.test') as sha_otro \gset
insert into public.gym_staff (gym_id, user_id, role)
select :'gym', ('f6800000-0000-4000-8000-00000000000' || n)::uuid, 'trainer' from generate_series(1, 6) n;

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.create_branch(:'gym', 'Norte', null) as norte \gset
select public.create_branch(:'gym', 'Sur', null) as sur \gset
-- Una invitación hecha en la prueba, todavía sin aceptar.
select public.invite_staff(:'gym', :'sha_nuevo', 'f•••@tap.test', 'trainer') as tok \gset

select is(public.choose_saas_plan(:'gym', 'estandar'), '{"plan_code": "estandar", "status": "active"}'::jsonb,
  'al terminar la prueba elige Estándar aunque tenga 7 de equipo y 3 sedes');
select is(public.my_gym_plan(:'gym') -> 'limits' -> 'staff', '{"used": 8, "max": 5}'::jsonb,
  'el equipo queda: 7 personas y 1 invitación de 5 lugares');
select is(public.my_gym_plan(:'gym') -> 'limits' -> 'branches', '{"used": 3, "max": 1}'::jsonb, 'las 3 sedes quedan');
select is((select count(*)::int from public.gym_staff where gym_id = :'gym' and status = 'active'), 7, 'nadie sale del equipo');

select throws_ok(format('select public.invite_staff(%L, %L, %L, %L)', :'gym', :'sha_otro', 'o•••@tap.test', 'trainer'),
  'P0001', 'STAFF_LIMIT_REACHED', 'por encima del tope no se invita a nadie más');
select throws_ok(format('select public.create_branch(%L, %L, null)', :'gym', 'Oeste'),
  'P0001', 'BRANCHES_NOT_IN_PLAN', 'ni se suma otra sede');
select lives_ok(format('select public.update_branch(%L, %L, null, false)', :'norte', 'Norte'), 'desactivar una sede se puede');
select throws_ok(format('select public.update_branch(%L, %L, null, true)', :'norte', 'Norte'),
  'P0001', 'BRANCHES_NOT_IN_PLAN', 'reactivarla por encima del tope no');

select set_config('request.jwt.claims', :'nuevo', true);
select throws_ok(format('select public.accept_staff_invite(%L)', :'tok'),
  'P0001', 'STAFF_INVITE_OVER_LIMIT', 'la invitación que quedó de la prueba no se acepta');

select set_config('request.jwt.claims', :'owner', true);
select lives_ok(format('select public.revoke_staff(%L, (select id from public.gym_staff where gym_id = %L and user_id = %L))',
  :'gym', :'gym', 'f6800000-0000-4000-8000-000000000001'), 'sacar a alguien del equipo se puede');
select throws_ok(format('select public.choose_saas_plan(%L, %L)', :'gym', 'free'),
  'P0001', 'PLAN_TOO_SMALL', 'fuera de la prueba, bajar a un plan que no alcanza sigue frenando');

-- Con lugar otra vez (4 de 5, sin la invitación vieja), se vuelve a invitar.
reset role;
update public.gym_staff_invites set revoked_at = now() where gym_id = :'gym';
update public.gym_staff set status = 'revoked', revoked_at = now()
 where gym_id = :'gym' and user_id in ('f6800000-0000-4000-8000-000000000002', 'f6800000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select lives_ok(format('select public.invite_staff(%L, %L, %L, %L)', :'gym', :'sha_otro', 'o•••@tap.test', 'trainer'),
  'debajo del tope se vuelve a invitar');

-- La prueba vence sola: otro Max en prueba con 7 de equipo y 3 sedes que no eligió plan a tiempo.
reset role;
insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f6810000-0000-4000-8000-00000000000' || n)::uuid, 'vence-solo-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(0, 6) n;
\set owner2 '{"sub":"f6810000-0000-4000-8000-000000000000","aal":"aal2","role":"authenticated"}'
set local role authenticated;
select set_config('request.jwt.claims', :'owner2', true);
select public.upsert_my_profile('Dueño 2', true, 't1', 'p1');
select public.create_gym('Tap Vence Solo', 'tap-vence-solo', 'Central') as gym2 \gset
reset role;
update public.gym_saas_subscriptions set plan_code = 'max', status = 'trialing', trial_ends_on = current_date + 3
 where gym_id = :'gym2';
insert into public.gym_staff (gym_id, user_id, role)
select :'gym2', ('f6810000-0000-4000-8000-00000000000' || n)::uuid, 'trainer' from generate_series(1, 6) n;
set local role authenticated;
select set_config('request.jwt.claims', :'owner2', true);
select public.create_branch(:'gym2', 'Norte', null);
select public.create_branch(:'gym2', 'Sur', null);
reset role;
update public.gym_saas_subscriptions set trial_ends_on = current_date - 1 where gym_id = :'gym2';
select private.job_saas_lifecycle();
select is((select plan_code || '/' || status from public.gym_saas_subscriptions where gym_id = :'gym2'), 'free/active',
  'la prueba que vence sola queda en Gratis');

set local role authenticated;
select set_config('request.jwt.claims', :'owner2', true);
select is(public.choose_saas_plan(:'gym2', 'estandar'), '{"plan_code": "estandar", "status": "active"}'::jsonb,
  'desde Gratis con 7 de equipo y 3 sedes sube a Estándar: no es una bajada');
select is((select count(*)::int from public.gym_staff where gym_id = :'gym2' and status = 'active'), 7, 'y nadie sale del equipo');
reset role;
update public.gym_saas_subscriptions set plan_code = 'max', status = 'active' where gym_id = :'gym2';
set local role authenticated;
select set_config('request.jwt.claims', :'owner2', true);
select throws_ok(format('select public.choose_saas_plan(%L, %L)', :'gym2', 'estandar'),
  'P0001', 'PLAN_TOO_SMALL', 'Max activo → Estándar con 7 de equipo sí es una bajada y frena');

select * from finish();
rollback;
