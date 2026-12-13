-- Sexo cifrado de "Mi progreso" (20261214000001): la RPC recibe solo el cifrado, la columna en claro queda para las
-- filas viejas hasta el backfill (pnpm rotate-keys) y toda fila tiene una de las dos.
begin;
select plan(11);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('e3400000-0000-4000-8000-000000000001', 'nueva-sexo@tap.test', now(), 'authenticated', 'authenticated'),
  ('e3400000-0000-4000-8000-000000000002', 'vieja-sexo@tap.test', now(), 'authenticated', 'authenticated');

-- Estructura.
select has_column('public', 'body_profiles', 'sex_encrypted', 'body_profiles tiene la columna cifrada');
select col_is_null('public', 'body_profiles', 'sex', 'la columna en claro acepta null (las filas nuevas no la usan)');
select is((select array_agg(pg_get_function_identity_arguments(p.oid)) from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'set_my_body_sex'),
  array['p_sex_encrypted text'], 'queda una sola set_my_body_sex y recibe el cifrado');

-- Restricciones: una de las dos columnas, y la cifrada con forma de cifrado.
select throws_ok($$ insert into public.body_profiles (user_id) values ('e3400000-0000-4000-8000-000000000002') $$,
  '23514', null, 'una figura sin sexo ni cifrado no entra');
select throws_ok($$ insert into public.body_profiles (user_id, sex_encrypted) values ('e3400000-0000-4000-8000-000000000002', 'male') $$,
  '23514', null, 'la columna cifrada no acepta texto en claro');
-- Una fila de antes del cifrado (como las de staging) sigue valiendo.
insert into public.body_profiles (user_id, sex) values ('e3400000-0000-4000-8000-000000000002', 'male');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e3400000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.set_my_body_sex(%L)', 'v1:k1:n:' || repeat('a', 191) || ':t'),
  'P0001', 'INVALID_INPUT', 'más de 200 caracteres: rechazado');
select throws_ok($$ select public.set_my_body_sex(null) $$, 'P0001', 'INVALID_INPUT', 'sin cifrado: rechazado');
select lives_ok($$ select public.set_my_body_sex('v1:k1:n:c:t') $$, 'un cifrado bien formado entra');
select is((select row(sex, sex_encrypted)::text from public.body_profiles), '(,v1:k1:n:c:t)',
  'la persona lee solo su fila, con el sexo solo cifrado');
select throws_ok($$ update public.body_profiles set sex_encrypted = 'v1:k1:x:y:z' $$, '42501', null,
  'no se puede pisar el cifrado por fuera de la RPC');

select set_config('request.jwt.claims', '{"sub":"e3400000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select is((select row(sex, sex_encrypted)::text from public.body_profiles), '(male,)',
  'la de antes del cifrado lee su fila vieja, hasta el backfill');
reset role;

select * from finish();
rollback;
