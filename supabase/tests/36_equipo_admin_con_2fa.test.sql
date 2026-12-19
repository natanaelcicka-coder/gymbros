-- Equipo de la Admin con 2FA (20261208000003): admin_set_platform_staff no da acceso a una cuenta sin un factor
-- verificado (con la contraseña sola alguien activaría el suyo y entraría a la Admin); desactivar anda igual.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f3600000-0000-4000-8000-000000000001', 'super-2fa@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3600000-0000-4000-8000-000000000002', 'nuevo-2fa@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('f3600000-0000-4000-8000-000000000001', 'superadmin');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set sup   '{"sub":"f3600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set nuevo '{"sub":"f3600000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

-- 1. Sin factor no se da acceso, y el rechazo no deja fila.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok($$ select public.admin_set_platform_staff('f3600000-0000-4000-8000-000000000002', 'superadmin', true) $$,
  'P0001', 'INVALID_INPUT', 'sin factor verificado no se da acceso a la Admin');
reset role;
select is((select count(*)::int from public.platform_staff where user_id = 'f3600000-0000-4000-8000-000000000002'), 0,
  'el rechazo no deja ninguna fila');

-- 2. Un factor sin verificar (el alta quedó a medias) tampoco alcanza.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), 'f3600000-0000-4000-8000-000000000002', 'tap-pendiente', 'totp', 'unverified', now(), now());
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok($$ select public.admin_set_platform_staff('f3600000-0000-4000-8000-000000000002', 'readonly', true) $$,
  'P0001', 'INVALID_INPUT', 'un factor sin verificar tampoco alcanza');

-- 3. Desactivar a alguien anda aunque no tenga factor.
select lives_ok($$ select public.admin_set_platform_staff('f3600000-0000-4000-8000-000000000002', 'readonly', false) $$,
  'desactivar anda sin factor');
reset role;
select is((select active from public.platform_staff where user_id = 'f3600000-0000-4000-8000-000000000002'), false,
  'queda desactivado');

-- 4. Con el factor verificado se da el acceso, y la persona entra con su segundo factor.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), 'f3600000-0000-4000-8000-000000000002', 'tap', 'totp', 'verified', now(), now());
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select lives_ok($$ select public.admin_set_platform_staff('f3600000-0000-4000-8000-000000000002', 'support', true) $$,
  'con factor verificado se da el acceso');
select set_config('request.jwt.claims', :'nuevo', true);
select lives_ok($$ select public.admin_list_gyms() $$, 'y entra a la Admin');
reset role;
select is((select role || ':' || active from public.platform_staff where user_id = 'f3600000-0000-4000-8000-000000000002'),
  'support:true', 'con el rol que se le dio');

select * from finish();
rollback;
