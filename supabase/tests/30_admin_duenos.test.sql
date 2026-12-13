-- Dueños en la Admin (20261202000001): admin_gym_staff da nombre, email y datos de soporte del equipo de un
-- gimnasio; admin_list_gyms suma el dueño (la búsqueda sigue siendo por nombre o @usuario).
begin;
select plan(27);

insert into auth.users (id, email, email_confirmed_at, aud, role, last_sign_in_at)
select ('d0000000-0000-4000-8000-000000000' || n)::uuid, 'duenos-' || n || '@tap.test', now(), 'authenticated',
       'authenticated', now() - interval '2 days'
  from generate_series(301, 305) n;
insert into public.platform_staff (user_id, role) values
  ('d0000000-0000-4000-8000-000000000302', 'superadmin'),
  ('d0000000-0000-4000-8000-000000000303', 'readonly');

\set owner  '{"sub":"d0000000-0000-4000-8000-000000000301","aal":"aal2","role":"authenticated"}'
\set sup    '{"sub":"d0000000-0000-4000-8000-000000000302","aal":"aal2","role":"authenticated"}'
\set sup1   '{"sub":"d0000000-0000-4000-8000-000000000302","aal":"aal1","role":"authenticated"}'
\set ro     '{"sub":"d0000000-0000-4000-8000-000000000303","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.upsert_my_profile('Marta Dueña', true, 't1', 'p1');
select public.create_gym('Tap Duenos', 'tap-duenos', 'Central') as gym \gset
reset role;

-- Una recepcionista activa, un entrenador dado de baja y el teléfono de la dueña (solo la pista se muestra).
insert into public.profiles (user_id, display_name) values
  ('d0000000-0000-4000-8000-000000000304', 'Rita Recepción'),
  ('d0000000-0000-4000-8000-000000000305', 'Ex Entrenador');
insert into public.gym_staff (gym_id, user_id, role, status) values
  (:'gym', 'd0000000-0000-4000-8000-000000000304', 'reception', 'active'),
  (:'gym', 'd0000000-0000-4000-8000-000000000305', 'trainer', 'revoked');
insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint)
values ('d0000000-0000-4000-8000-000000000301', 'phone', 'v1:k:n:c:t', repeat('a', 64), '4321');

-- 1. Permisos.
select ok(not has_function_privilege('anon', 'public.admin_gym_staff(uuid)', 'EXECUTE'), 'anon no ejecuta admin_gym_staff');
select ok(not has_function_privilege('anon', 'public.admin_list_gyms(text, integer, integer, text)', 'EXECUTE'),
  'anon no ejecuta admin_list_gyms');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select throws_ok(format('select public.admin_gym_staff(%L::uuid)', :'gym'), 'P0001', 'FORBIDDEN', 'una dueña no ve el equipo desde la Admin');
select throws_ok($$ select public.admin_list_gyms(null, 1, 0, 'inactive') $$, 'P0001', 'FORBIDDEN',
  'las alertas de la plataforma no están disponibles para una dueña');
select set_config('request.jwt.claims', :'sup1', true);
select throws_ok(format('select public.admin_gym_staff(%L::uuid)', :'gym'), 'P0001', 'MFA_REQUIRED', 'sin segundo factor no hay datos');
select set_config('request.jwt.claims', :'sup', true);
select throws_ok($$ select public.admin_gym_staff(gen_random_uuid()) $$, 'P0001', 'NOT_FOUND', 'un gimnasio que no existe');
select set_config('request.jwt.claims', :'ro', true);
select lives_ok(format('select public.admin_gym_staff(%L::uuid)', :'gym'), 'solo lectura ve el equipo');

-- 2. El equipo: la dueña primero, con nombre, email y la pista del teléfono; la baja no aparece.
select set_config('request.jwt.claims', :'sup', true);
select public.admin_gym_staff(:'gym') as staff \gset
select is(jsonb_array_length(:'staff'::jsonb), 2, 'dos activos: la dueña y la recepcionista');
select is(:'staff'::jsonb -> 0 ->> 'role', 'owner', 'la dueña va primero');
select is(:'staff'::jsonb -> 0 ->> 'display_name', 'Marta Dueña', 'con su nombre');
select is(:'staff'::jsonb -> 0 ->> 'email', 'duenos-301@tap.test', 'con su email');
select is(:'staff'::jsonb -> 0 ->> 'phone_hint', '4321', 'del teléfono, solo los últimos dígitos');
select ok(not (:'staff'::jsonb -> 0 ? 'value_encrypted') and :'staff'::text not like '%v1:k:n:c:t%',
  'el teléfono cifrado no sale');
select is(:'staff'::jsonb -> 1 ->> 'display_name', 'Rita Recepción', 'la recepcionista después');

select throws_ok($$ select public.admin_list_gyms(null, 1, 0, 'otro') $$, 'P0001', 'INVALID_INPUT',
  'no se ignora una alerta inválida');
select is((select l.gym_id from public.admin_list_gyms('tap-duenos', 1, 0, 'inactive') l), :'gym'::uuid,
  'el gimnasio sin ingresos aparece en la alerta y admite búsqueda');
select is_empty($$ select * from public.admin_list_gyms('tap-duenos', 1, 1, 'inactive') $$,
  'el desplazamiento se aplica a la lista filtrada');
select is_empty($$ select * from public.admin_list_gyms('tap-duenos', 50, 0, 'at_limit') $$,
  'el gimnasio vacío está por debajo del límite');
select is_empty($$ select * from public.admin_list_gyms('tap-duenos', 50, 0, 'read_only') $$,
  'el gimnasio nuevo no está en solo lectura');
select is((select count(*)::int from public.admin_list_gyms(null, 200, 0, 'inactive')),
  least(200, (public.admin_overview()->>'gyms_without_checkins_7d')::int), 'el total coincide con Inicio');

-- 3. La lista: el dueño en cada fila; se busca por el gimnasio, no por el email del dueño.
select is((select l.owner_email from public.admin_list_gyms('tap-duenos', 50, 0) l where l.gym_id = :'gym'),
  'duenos-301@tap.test', 'la lista trae el email del dueño');
select is((select l.owner_name from public.admin_list_gyms('tap-duenos', 50, 0) l where l.gym_id = :'gym'),
  'Marta Dueña', 'y su nombre');
select ok(exists (select 1 from public.admin_list_gyms('@tap-duenos', 50, 0) l where l.gym_id = :'gym'),
  'el @usuario se encuentra con la arroba adelante');
select ok(not exists (select 1 from public.admin_list_gyms('duenos-301@tap', 50, 0) l where l.gym_id = :'gym'),
  'no se busca por el email del dueño: la búsqueda va en la URL');
select ok(not exists (select 1 from public.admin_list_gyms('tap\_duenos', 50, 0) l where l.gym_id = :'gym'),
  'el guion bajo se busca como texto, no como comodín');
reset role;

-- 4. Cada lectura del equipo queda auditada (por eso no es "stable": PostgREST la correría de solo lectura).
select is((select p.provolatile::text from pg_proc p where p.oid = 'public.admin_gym_staff(uuid)'::regprocedure), 'v',
  'admin_gym_staff no es stable: tiene que poder escribir la auditoría');
select ok(exists (select 1 from public.audit_logs a where a.action = 'admin.gym_staff' and a.gym_id = :'gym'),
  'la lectura queda en la auditoría');

select * from finish();
rollback;
