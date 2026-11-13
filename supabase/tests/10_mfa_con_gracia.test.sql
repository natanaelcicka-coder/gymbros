-- Segundo factor con 14 días de gracia para el staff (20261122000004): dentro de la gracia y sin factor
-- verificado alcanza con aal1; afuera, o con un factor ya activado, hace falta aal2. La Admin no cambia.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(27);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000101', 'gracia-dueno@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000102', 'gracia-recepcion@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000103', 'gracia-con-factor@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000104', 'gracia-admin@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000105', 'gracia-reinvitado@tap.test', now(), 'authenticated', 'authenticated');

\set dueno1 '{"sub":"d0000000-0000-4000-8000-000000000101","aal":"aal1","role":"authenticated"}'
\set dueno2 '{"sub":"d0000000-0000-4000-8000-000000000101","aal":"aal2","role":"authenticated"}'
\set rec1   '{"sub":"d0000000-0000-4000-8000-000000000102","aal":"aal1","role":"authenticated"}'
\set rec2   '{"sub":"d0000000-0000-4000-8000-000000000102","aal":"aal2","role":"authenticated"}'
\set fac1   '{"sub":"d0000000-0000-4000-8000-000000000103","aal":"aal1","role":"authenticated"}'
\set fac2   '{"sub":"d0000000-0000-4000-8000-000000000103","aal":"aal2","role":"authenticated"}'
\set adm1   '{"sub":"d0000000-0000-4000-8000-000000000104","aal":"aal1","role":"authenticated"}'
\set re1    '{"sub":"d0000000-0000-4000-8000-000000000105","aal":"aal1","role":"authenticated"}'

insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000104', 'superadmin');

set local role authenticated;
select set_config('request.jwt.claims', :'dueno1', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', :'fac1', true);
select public.upsert_my_profile('Con factor', true, 't1', 'p1');

-- 1. El dueño crea su gimnasio y lo usa con aal1: arranca su gracia.
select set_config('request.jwt.claims', :'dueno1', true);
select public.create_gym('Tap Gracia', 'tap-gracia', 'Central') as gym \gset
select lives_ok(format($$ select public.create_gym_plan(%L, 'Mensual', null, 'month', 1, 'start_date', null, 20000, current_date) $$, :'gym'),
  'en la gracia, el dueño escribe con aal1');
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 1, 'y ve las filas de su gimnasio');
select is(public.my_workspaces() -> 'has_mfa', 'false'::jsonb, 'my_workspaces: todavía no tiene factor');
select is(public.my_workspaces() -> 'staff' -> 0 -> 'mfa_ok', 'true'::jsonb, 'my_workspaces: mfa_ok en la gracia');
select ok((public.my_workspaces() -> 'staff' -> 0 ->> 'mfa_required_from')::timestamptz
            between now() + interval '14 days' - interval '1 minute' and now() + interval '14 days',
  'my_workspaces: obligatorio a los 14 días del alta');
reset role;

-- 2. Pasaron 15 días: con aal1 ya no ve ni toca nada; con aal2 sí.
update public.gym_staff set created_at = now() - interval '15 days'
 where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000101';
-- La recepcionista entra hoy: tiene su propia gracia, contada desde su fila.
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'd0000000-0000-4000-8000-000000000102', 'reception');

set local role authenticated;
select set_config('request.jwt.claims', :'dueno1', true);
select throws_ok(format($$ select public.create_gym_plan(%L, 'Otro', null, 'month', 1, 'start_date', null, 20000, current_date) $$, :'gym'),
  'P0001', 'MFA_REQUIRED', 'fuera de la gracia, aal1 da MFA_REQUIRED');
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 0, 'y el RLS no le muestra filas');
select is((select count(*)::int from public.gyms where id = :'gym'), 0, 'ni el gimnasio');
select is(public.my_workspaces() -> 'staff' -> 0 -> 'mfa_ok', 'false'::jsonb, 'my_workspaces: mfa_ok en false');
select set_config('request.jwt.claims', :'dueno2', true);
select lives_ok(format($$ select public.create_gym_plan(%L, 'Otro', null, 'month', 1, 'start_date', null, 20000, current_date) $$, :'gym'),
  'con aal2 anda');
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 2, 'y ve todo');

-- 3. Empleado nuevo: su gracia es suya, aunque el dueño ya la haya pasado.
select set_config('request.jwt.claims', :'rec1', true);
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 2, 'la recepcionista nueva ve con aal1');
select lives_ok(format($$ select public.search_gym_members(%L, 'zz', null) $$, :'gym'), 'y pasa por sus RPC');
select throws_ok(format($$ select public.create_gym_plan(%L, 'X', null, 'month', 1, 'start_date', null, 1, current_date) $$, :'gym'),
  'P0001', 'FORBIDDEN', 'la gracia no le da permisos de dueño');
reset role;

-- 4. Si activó un factor, lo tiene que usar aunque esté en gracia.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), 'd0000000-0000-4000-8000-000000000102', 'tap', 'totp', 'verified', now(), now());
set local role authenticated;
select set_config('request.jwt.claims', :'rec1', true);
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 0, 'con factor y aal1 no ve nada');
select throws_ok(format($$ select public.search_gym_members(%L, 'zz', null) $$, :'gym'), 'P0001', 'MFA_REQUIRED',
  'con factor y aal1 da MFA_REQUIRED aunque esté en gracia');
select is(public.my_workspaces() -> 'has_mfa', 'true'::jsonb, 'my_workspaces: has_mfa');
select set_config('request.jwt.claims', :'rec2', true);
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 2, 'con aal2 vuelve a ver');
reset role;

-- 4b. Quitar el factor no devuelve la gracia: la primera activación queda registrada.
delete from auth.mfa_factors where user_id = 'd0000000-0000-4000-8000-000000000102';
set local role authenticated;
select set_config('request.jwt.claims', :'rec1', true);
select throws_ok(format($$ select public.search_gym_members(%L, 'zz', null) $$, :'gym'), 'P0001', 'MFA_REQUIRED',
  'sin el factor que quitó, sigue necesitando aal2 aunque esté en gracia');
select is(public.my_workspaces() -> 'has_mfa', 'true'::jsonb, 'my_workspaces: has_mfa sigue en true');
reset role;

-- 5. create_gym: con factor verificado pide aal2.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), 'd0000000-0000-4000-8000-000000000103', 'tap', 'totp', 'verified', now(), now());
set local role authenticated;
select set_config('request.jwt.claims', :'fac1', true);
select throws_ok($$ select public.create_gym('Tap Factor', 'tap-gracia-factor', 'Central') $$, 'P0001', 'MFA_REQUIRED',
  'create_gym con factor y aal1 da MFA_REQUIRED');
select set_config('request.jwt.claims', :'fac2', true);
select lives_ok($$ select public.create_gym('Tap Factor', 'tap-gracia-factor', 'Central') $$, 'con aal2 anda');

-- 6. La Admin de GymBrOS sigue exigiendo aal2 siempre, aunque el usuario sea staff en gracia.
reset role;
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'd0000000-0000-4000-8000-000000000104', 'trainer');
set local role authenticated;
select set_config('request.jwt.claims', :'adm1', true);
select throws_ok($$ select public.admin_overview() $$, 'P0001', 'MFA_REQUIRED', 'admin_* exige aal2');
select ok(not private.is_platform_superadmin(), 'is_platform_superadmin sigue en false sin aal2');
reset role;

-- 7. Revocar y volver a invitar no reinicia la gracia: accept_staff_invite conserva el alta original.
-- Con 4 personas activas, Free (tope 2) frenaría la invitación: el gimnasio pasa a Estándar (tope 5).
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym';
insert into public.gym_staff (gym_id, user_id, role, created_at)
values (:'gym', 'd0000000-0000-4000-8000-000000000105', 'trainer', now() - interval '15 days') returning id as staff_re \gset
select private.sha256_hex('gracia-reinvitado@tap.test') as re_sha \gset
set local role authenticated;
select set_config('request.jwt.claims', :'re1', true);
select public.upsert_my_profile('Reinvitado', true, 't1', 'p1');
select set_config('request.jwt.claims', :'dueno2', true);
select public.revoke_staff(:'gym', :'staff_re');
select public.invite_staff(:'gym', :'re_sha', 'g•••@tap.test', 'trainer') as re_tok \gset
select set_config('request.jwt.claims', :'re1', true);
select public.accept_staff_invite(:'re_tok');
select is(public.my_workspaces() -> 'staff' -> 0 -> 'mfa_ok', 'false'::jsonb, 'reinvitado: la gracia no vuelve a empezar');
select is((select count(*)::int from public.gym_plans where gym_id = :'gym'), 0, 'y con aal1 no ve nada');
reset role;

-- Las políticas usan has_gym_role (que ahora pasa por staff_mfa_ok) y no el helper directo.
select is((select count(*)::int from pg_policies where qual like '%is_aal2%' or with_check like '%is_aal2%'), 0,
  'ninguna política mira is_aal2 por su cuenta');

select * from finish();
rollback;
