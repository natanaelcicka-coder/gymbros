-- P2-02 · Acceso cruzado en Storage: buckets privados medical (aptos) y avatars (fotos de perfil).
-- Las filas de storage.objects se siembran como postgres; lo que se prueba son las políticas RLS,
-- que es lo que consulta la API de Storage con el JWT del usuario. No se sube ningún archivo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(27);

create schema tap;
grant usage on schema tap to authenticated, anon;
create function tap.act(p_user uuid, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'aal', p_aal, 'role', 'authenticated')::text, true);
$$;
-- Nombres de los objetos del bucket que ve el rol activo.
create function tap.seen(p_bucket text) returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from storage.objects where bucket_id = p_bucket;
$$;
grant execute on all functions in schema tap to authenticated, anon;

-- Dueños de A y de B; en A, un recepcionista, un entrenador y dos socios con cuenta.
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('a0000000-0000-4000-8000-000000000003', 'a@sto.test', now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-000000000003', 'b@sto.test', now(), 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-000000000003', 'socio1@sto.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000003', 'socio2@sto.test', now(), 'authenticated', 'authenticated'),
  ('e0000000-0000-4000-8000-000000000003', 'recepcion@sto.test', now(), 'authenticated', 'authenticated'),
  ('f0000000-0000-4000-8000-000000000003', 'profe@sto.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal1');
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
select public.create_gym('Sto A', 'sto-a', 'Central') as gym_a \gset
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal1');
select public.upsert_my_profile('Beto', true, 't1', 'p1');
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select public.create_gym('Sto B', 'sto-b', 'Central') as gym_b \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym_a', 'e0000000-0000-4000-8000-000000000003', 'reception'),
  (:'gym_a', 'f0000000-0000-4000-8000-000000000003', 'trainer');
-- Todo el staff ya pasó los 14 días de gracia del segundo factor: sin aal2 no ve nada.
update public.gym_staff set created_at = now() - interval '15 days' where gym_id in (:'gym_a', :'gym_b');
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'c0000000-0000-4000-8000-000000000003', 'Socio Uno', 'manual', 'active') returning id as own_a \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'd0000000-0000-4000-8000-000000000003', 'Socio Dos', 'manual', 'active') returning id as other_a \gset

select :'gym_a' || '/' || :'own_a' || '/' as dir_own,
       :'gym_a' || '/' || :'other_a' || '/' as dir_other,
       :'gym_b' || '/' || :'own_a' || '/' as dir_b \gset
select :'dir_own' || '11111111-1111-4111-8111-111111111111.bin' as apto_own,
       :'dir_other' || '22222222-2222-4222-8222-222222222222.bin' as apto_other \gset

insert into storage.objects (bucket_id, name) values
  ('medical', :'apto_own'), ('medical', :'apto_other'),
  ('avatars', 'c0000000-0000-4000-8000-000000000003/foto.jpg'),
  ('avatars', 'a0000000-0000-4000-8000-000000000003/foto.jpg');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- medical · leer: el dueño del gimnasio o el socio dueño del apto. Nadie más.
-- ---------------------------------------------------------------------------
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('medical'), (select array_agg(n order by n) from unnest(array[:'apto_own', :'apto_other']) n),
  'el dueño de A ve los aptos de su gimnasio');
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('medical'), '{}'::text[], 'sin MFA el dueño no ve ningún apto');
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('medical'), '{}'::text[], 'el dueño de B no ve los aptos de A');
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('medical'), '{}'::text[], 'recepción sube aptos pero no los lee');
select tap.act('f0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('medical'), '{}'::text[], 'el entrenador no ve aptos');
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('medical'), array[:'apto_own'], 'el socio ve su apto y no el de otro socio');

-- medical · subir: dueño o recepción de ESE gimnasio.
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_own' || 'rec.bin'),
  'recepción sube un apto en su gimnasio');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_b' || 'rec.bin'),
  '42501', null, 'recepción de A no sube a la carpeta de B');
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_own' || 'b.bin'),
  '42501', null, 'el dueño de B no sube a la carpeta de A');
select tap.act('f0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_own' || 'profe.bin'),
  '42501', null, 'el entrenador no sube aptos');
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_own' || 'socio.bin'),
  '42501', null, 'el socio no sube un apto ni en su propia carpeta');

-- medical · sin políticas de update ni delete: un apto no se pisa ni se borra, ni siquiera el dueño.
-- storage.protect_delete corta cualquier delete directo; se habilita para llegar a probar la política.
set local storage.allow_delete_query = 'true';
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
with u as (update storage.objects set name = name || '.x' where bucket_id = 'medical' returning 1)
select is((select count(*)::int from u), 0, 'el dueño no puede renombrar un apto');
with d as (delete from storage.objects where bucket_id = 'medical' returning 1)
select is((select count(*)::int from d), 0, 'el dueño no puede borrar un apto');

-- ---------------------------------------------------------------------------
-- avatars · ver: uno mismo, o el staff (con MFA) de un gimnasio donde esa persona es socia.
-- ---------------------------------------------------------------------------
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('avatars'), '{c0000000-0000-4000-8000-000000000003/foto.jpg}'::text[], 'el socio ve solo su foto');
select tap.act('d0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('avatars'), '{}'::text[], 'otro socio del mismo gimnasio no ve la foto');
select tap.act('f0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('avatars'), '{c0000000-0000-4000-8000-000000000003/foto.jpg}'::text[], 'el staff de A ve la foto de su socio');
select tap.act('f0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('avatars'), '{}'::text[], 'sin MFA el staff no ve fotos de socios');
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('avatars'), '{}'::text[], 'el dueño de B no ve fotos de socios de A');

-- avatars · subir: solo a la carpeta propia.
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'c0000000-0000-4000-8000-000000000003/nueva.jpg') $$,
  'el socio sube su foto');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'a0000000-0000-4000-8000-000000000003/x.jpg') $$,
  '42501', null, 'el socio no sube a la carpeta de otro usuario');
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'c0000000-0000-4000-8000-000000000003/x.jpg') $$,
  '42501', null, 'el staff no sube a la carpeta de su socio');

-- avatars · borrar: solo lo propio (el staff la ve pero no la borra). Sin update.
with d as (delete from storage.objects where bucket_id = 'avatars'
            and name like 'c0000000-0000-4000-8000-000000000003/%' returning 1)
select is((select count(*)::int from d), 0, 'el staff no borra la foto de su socio');
select tap.act('d0000000-0000-4000-8000-000000000003', 'aal1');
with d as (delete from storage.objects where bucket_id = 'avatars' returning 1)
select is((select count(*)::int from d), 0, 'otro socio no borra fotos ajenas');
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
with u as (update storage.objects set name = name || '.x' where bucket_id = 'avatars' returning 1)
select is((select count(*)::int from u), 0, 'nadie renombra una foto: una nueva es un archivo nuevo');
with d as (delete from storage.objects where bucket_id = 'avatars' returning 1)
select is((select count(*)::int from d), 2, 'el socio borra sus fotos (y solo las suyas)');

-- anon: ninguna política lo alcanza.
set local role anon;
select is(tap.seen('medical') || tap.seen('avatars'), '{}'::text[], 'anon no ve nada en medical ni en avatars');
reset role;

-- Control final: lo que nadie debía tocar sigue ahí (solo lo de este test: la base local puede tener más).
select is(
  (select array_agg(name order by name) from storage.objects where bucket_id in ('medical', 'avatars')
    and (name like :'gym_a' || '/%' or name like '_0000000-0000-4000-8000-000000000003/%') and name not like '%/rec.bin'),
  (select array_agg(n order by n) from unnest(array[:'apto_own', :'apto_other', 'a0000000-0000-4000-8000-000000000003/foto.jpg']) n),
  'quedan los dos aptos y la foto de Ana; del socio, nada');

select * from finish();
rollback;
