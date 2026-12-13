-- P2-09 / DEC-08 (20261213050003): las 8 acciones de la Admin que piden el código del autenticador en pantalla
-- lo exigen también en la base: el claim amr del JWT tiene que traer un TOTP verificado hace menos de 5 minutos.
-- Llamarlas directo por PostgREST con una sesión aal2 vieja da REAUTH_REQUIRED y no deja fila.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(16);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f7600000-0000-4000-8000-000000000001', 'super-codigo@tap.test', now(), 'authenticated', 'authenticated'),
  ('f7600000-0000-4000-8000-000000000002', 'nuevo-codigo@tap.test', now(), 'authenticated', 'authenticated'),
  ('f7600000-0000-4000-8000-000000000003', 'socio-codigo@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('f7600000-0000-4000-8000-000000000001', 'superadmin');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), 'f7600000-0000-4000-8000-000000000002', 'tap', 'totp', 'verified', now(), now());

\set sup   'f7600000-0000-4000-8000-000000000001'
\set nuevo 'f7600000-0000-4000-8000-000000000002'
\set socio 'f7600000-0000-4000-8000-000000000003'

-- Claims de cada sesión. amr trae cada método con la hora (epoch) en que se verificó, como lo pone Supabase Auth.
create function pg_temp.claims(p_user uuid, p_aal text, p_method text default null, p_ago integer default 0)
returns text language sql as $$
  select json_build_object('sub', p_user, 'aal', p_aal, 'role', 'authenticated',
    'amr', case when p_method is null then null
           else json_build_array(json_build_object('method', p_method, 'timestamp', extract(epoch from now())::bigint - p_ago)) end)::text;
$$;
select pg_temp.claims(:'sup', 'aal2') as c_sin_amr,
       pg_temp.claims(:'sup', 'aal2', 'totp', 301) as c_viejo,
       pg_temp.claims(:'sup', 'aal2', 'password', 0) as c_password,
       pg_temp.claims(:'socio', 'aal2', 'totp', 0) as c_socio,
       pg_temp.claims(:'sup', 'aal1', 'totp', 0) as c_aal1,
       pg_temp.claims(:'sup', 'aal2', 'totp', 299) as c_casi,
       pg_temp.claims(:'sup', 'aal2', 'totp', 0) as c_recien \gset

set local role authenticated;

-- 1. Sesión aal2 sin código reciente: las acciones graves no pasan y no dejan fila.
select set_config('request.jwt.claims', :'c_sin_amr', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'REAUTH_REQUIRED', 'sin amr no se nombra a nadie en el equipo');
select throws_ok(format($$ select public.admin_open_access_grant(null, %L, 'contact', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA', 15) $$, :'socio'),
  'P0001', 'REAUTH_REQUIRED', 'sin amr no se abre un acceso de emergencia');
select throws_ok($$ select public.admin_set_gym_status(null, null, null) $$,
  'P0001', 'REAUTH_REQUIRED', 'el código se pide antes de validar los datos');
select lives_ok($$ select public.admin_list_gyms() $$, 'leer no pide código reciente: alcanza con aal2');

select set_config('request.jwt.claims', :'c_viejo', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'REAUTH_REQUIRED', 'un código de hace más de 5 minutos ya no vale');
select set_config('request.jwt.claims', :'c_password', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'REAUTH_REQUIRED', 'la contraseña recién puesta no reemplaza al código');
select set_config('request.jwt.claims',
  '{"sub":"f7600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated","amr":["totp"]}', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'REAUTH_REQUIRED', 'amr sin hora no cuenta como código reciente');

reset role;
select is((select count(*)::int from public.platform_staff where user_id = :'nuevo'), 0, 'los rechazos no dejan staff');
select is((select count(*)::int from public.admin_access_grants where target_user_id = :'socio'), 0, 'ni accesos abiertos');
set local role authenticated;

-- 2. El orden de siempre: primero el rol, después aal2, después el código.
select set_config('request.jwt.claims', :'c_socio', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'FORBIDDEN', 'sin rol de plataforma, FORBIDDEN aunque tenga código reciente');
select set_config('request.jwt.claims', :'c_aal1', true);
select throws_ok(format($$ select public.admin_set_platform_staff(%L, 'superadmin', true) $$, :'nuevo'),
  'P0001', 'MFA_REQUIRED', 'aal1 sigue dando MFA_REQUIRED');

-- 3. Con el código de hace menos de 5 minutos, anda.
select set_config('request.jwt.claims', :'c_casi', true);
select lives_ok(format($$ select public.admin_set_platform_staff(%L, 'support', true) $$, :'nuevo'),
  'con un código de hace 4:59 se nombra staff');
select set_config('request.jwt.claims', :'c_recien', true);
select lives_ok(format($$ select public.admin_open_access_grant(null, %L, 'contact', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA', 15) $$, :'socio'),
  'con un código recién verificado se abre el acceso');
reset role;
select is((select role from public.platform_staff where user_id = :'nuevo' and active), 'support', 'queda el staff nombrado');
select is((select count(*)::int from public.admin_access_grants where target_user_id = :'socio'), 1, 'y el acceso abierto');

-- 4. Exactamente las 8 acciones graves llevan el chequeo (si una migración nueva copia una sin él, falla acá).
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'admin\_%' and p.prosrc like '%assert_recent_totp%'),
  array['admin_change_gym_plan', 'admin_extend_trial', 'admin_open_access_grant', 'admin_set_early_access',
        'admin_set_gym_courtesy', 'admin_set_gym_status', 'admin_set_platform_staff', 'admin_set_price_override'],
  'las 8 acciones que piden código en la Admin lo exigen en la base');

select * from finish();
rollback;
