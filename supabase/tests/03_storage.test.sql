-- P2-02 · Acceso cruzado en Storage: buckets privados medical (aptos) y avatars (fotos de perfil).
-- Auditoría 3, hallazgo 20 (20261208000014): topes de archivos por carpeta en medical, avatars y gym-logos.
-- Auditoría 4, A1 (20261209010001): el dueño lee sus logos, que es lo que le deja borrar el anterior.
-- Auditoría 4, B17 (20261209010002): tope diario de archivos de aptos por gimnasio.
-- El tope es un trigger: también se prueba como postgres, que es como guarda la API de Storage una subida
-- con URL firmada o TUS (sin RLS).
-- Las filas de storage.objects se siembran como postgres; lo que se prueba son las políticas RLS,
-- que es lo que consulta la API de Storage con el JWT del usuario. No se sube ningún archivo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(56);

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
-- Subir aptos exige la función en el plan, y create_gym arranca en Gratis.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_a';
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'c0000000-0000-4000-8000-000000000003', 'Socio Uno', 'manual', 'active') returning id as own_a \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'd0000000-0000-4000-8000-000000000003', 'Socio Dos', 'manual', 'active') returning id as other_a \gset

select :'gym_a' || '/' || :'own_a' || '/' as dir_own,
       :'gym_a' || '/' || :'other_a' || '/' as dir_other,
       :'gym_b' || '/' || :'own_a' || '/' as dir_b \gset
select :'dir_own' || '11111111-1111-4111-8111-111111111111.bin' as apto_own,
       :'dir_other' || '22222222-2222-4222-8222-222222222222.bin' as apto_other \gset
select :'dir_own' || '33333333-3333-4333-8333-333333333333.bin' as tope_3,
       :'dir_own' || '44444444-4444-4444-8444-444444444444.bin' as tope_4 \gset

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

-- medical · topes: con el apto en el plan, a un socio que existe y con hasta 3 archivos que ningún apto usa.
-- Cada apto nuevo es otro archivo y los viejos quedan: los ya registrados no cuentan.
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'tope_3'),
  'recepción sube un tercer archivo suelto del socio');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'tope_4'),
  '42501', null, 'el cuarto archivo que ningún apto usa se rechaza');
reset role;
insert into public.medical_clearances (gym_id, gym_member_id, expires_on, file_path, uploaded_by) values
  (:'gym_a', :'own_a', current_date + 365, :'apto_own', 'e0000000-0000-4000-8000-000000000003'),
  (:'gym_a', :'own_a', current_date + 365, :'tope_3', 'e0000000-0000-4000-8000-000000000003');
set local role authenticated;
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'tope_4'),
  'con los aptos registrados, el socio puede tener uno nuevo');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)',
    :'gym_a' || '/99999999-9999-4999-8999-999999999999/x.bin'),
  '42501', null, 'no se sube a la carpeta de un socio que no existe');
reset role;
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)',
    :'gym_a' || '/99999999-9999-4999-8999-999999999999/x.bin'),
  '42501', null, 'como superusuario (URL firmada) tampoco se sube a la carpeta de un socio que no existe');
set local role authenticated;
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)',
    :'gym_a' || '/' || replace(:'own_a', '-', '') || '/x.bin'),
  '42501', null, 'la carpeta del socio escrita sin guiones no esquiva el tope');
reset role;
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gym_a';
set local role authenticated;
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_other' || 'gratis.bin'),
  '42501', null, 'sin el apto en el plan no se sube ningún archivo');
reset role;
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_other' || 'gratis.bin'),
  '42501', null, 'como superusuario (URL firmada) tampoco se sube un apto sin la función en el plan');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_a';

-- medical · tope diario por gimnasio (auditoría 4, B17, 20261209010002): un apto registrado deja de contar para
-- la carpeta y las fichas no tienen límite, así que el freno de verdad es este. Hasta acá entraron 5 archivos
-- (2 de la siembra, rec.bin, tope_3 y tope_4); los rechazados vuelven atrás con su contador.
select is((select hits from public.rate_limits where bucket = 'medical_upload:' || :'gym_a'), 5,
  'cada archivo de apto que entra suma uno al tope diario del gimnasio; los rechazados, no');
update public.rate_limits set hits = 100 where bucket = 'medical_upload:' || :'gym_a';
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_other' || 'rec.bin'),
  'P0001', 'RATE_LIMITED', 'como superusuario (URL firmada) tampoco entra el archivo 101 del día');
set local role authenticated;
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_other' || 'rec.bin'),
  'P0001', 'RATE_LIMITED', 'con 100 archivos subidos hoy, el gimnasio no sube más aptos hasta mañana');
reset role;
update public.rate_limits set hits = 99 where bucket = 'medical_upload:' || :'gym_a';
-- Como postgres: los usuarios no leen storage.buckets.
select is((select file_size_limit from storage.buckets where id = 'medical'), 4195328::bigint,
  'el bucket medical acepta 4 MiB (el corte de la app) más el encabezado del cifrado');
set local role authenticated;
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''medical'', %L)', :'dir_other' || 'rec.bin'),
  'el archivo 100 del día todavía entra');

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
-- Auditoría 4 (20261209010003): con la ficha archivada ya no es socio de ese gimnasio.
reset role;
update public.gym_members set status = 'archived' where id = :'own_a';
set local role authenticated;
select tap.act('f0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('avatars'), '{}'::text[], 'con la ficha archivada, el staff ya no ve la foto');
select tap.act('c0000000-0000-4000-8000-000000000003', 'aal1');
select is(tap.seen('avatars'), '{c0000000-0000-4000-8000-000000000003/foto.jpg}'::text[], 'el socio archivado sigue viendo su foto');
reset role;
update public.gym_members set status = 'active' where id = :'own_a';
set local role authenticated;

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

-- avatars · tope: hasta 3 archivos por carpeta. La app sube la foto nueva y después borra la anterior.
select tap.act('d0000000-0000-4000-8000-000000000003', 'aal1');
insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/1.jpg');
insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/2.jpg');
delete from storage.objects where bucket_id = 'avatars' and name = 'd0000000-0000-4000-8000-000000000003/1.jpg';
insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/3.jpg');
delete from storage.objects where bucket_id = 'avatars' and name = 'd0000000-0000-4000-8000-000000000003/2.jpg';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/4.jpg') $$,
  'cambiar la foto varias veces no choca con el tope');
insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/5.jpg');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/6.jpg') $$,
  '42501', null, 'la cuarta foto sin borrar ninguna se rechaza');
reset role;
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'd0000000-0000-4000-8000-000000000003/7.jpg') $$,
  '42501', null, 'como superusuario (URL firmada) tampoco entra la cuarta foto');
set local role authenticated;
with d as (delete from storage.objects where bucket_id = 'avatars'
            and name like 'd0000000-0000-4000-8000-000000000003/%' returning 1)
select is((select count(*)::int from d), 3, 'el socio borra sus 3 fotos');

-- ---------------------------------------------------------------------------
-- gym-logos · subir: solo el dueño de ESE gimnasio y hasta 3 archivos, porque el bucket es público.
-- ---------------------------------------------------------------------------
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L)', :'gym_a' || '/b.jpg'),
  '42501', null, 'el dueño de B no sube un logo a la carpeta de A');
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L), (''gym-logos'', %L), (''gym-logos'', %L)',
    :'gym_a' || '/1.jpg', :'gym_a' || '/2.jpg', :'gym_a' || '/3.jpg'),
  'el dueño sube logos a su gimnasio');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L)', :'gym_a' || '/4.jpg'),
  '42501', null, 'el cuarto logo sin borrar ninguno se rechaza: el bucket público no sirve de hosting');
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L)', replace(:'gym_a', '-', '') || '/x.jpg'),
  '42501', null, 'la carpeta del gimnasio escrita sin guiones no esquiva el tope');
reset role;
select throws_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L)', :'gym_a' || '/5.jpg'),
  '42501', null, 'como superusuario (URL firmada) tampoco entra el cuarto logo');

-- gym-logos · borrar (auditoría 4, A1): Postgres solo borra lo que la sesión puede leer. Sin la política de
-- lectura del dueño (20261209010001) el borrado devolvía 0 filas sin error y el cuarto logo no entraba nunca.
set local role authenticated;
select tap.act('b0000000-0000-4000-8000-000000000003', 'aal2');
select is(tap.seen('gym-logos'), '{}'::text[], 'el dueño de B no lista los logos de A');
with d as (delete from storage.objects where bucket_id = 'gym-logos' returning 1)
select is((select count(*)::int from d), 0, 'el dueño de B no borra los logos de A');
select tap.act('e0000000-0000-4000-8000-000000000003', 'aal2');
with d as (delete from storage.objects where bucket_id = 'gym-logos' returning 1)
select is((select count(*)::int from d), 0, 'recepción no borra el logo de su gimnasio');
select tap.act('a0000000-0000-4000-8000-000000000003', 'aal2');
with d as (delete from storage.objects where bucket_id = 'gym-logos' and name = :'gym_a' || '/1.jpg' returning 1)
select is((select count(*)::int from d), 1, 'el dueño borra su logo anterior');
select lives_ok(format('insert into storage.objects (bucket_id, name) values (''gym-logos'', %L)', :'gym_a' || '/4.jpg'),
  'después de borrar el anterior, el logo nuevo entra');
reset role;

-- anon: ninguna política lo alcanza (el logo se ve por su URL pública, que no pasa por las políticas).
set local role anon;
select is(tap.seen('medical') || tap.seen('avatars') || tap.seen('gym-logos'), '{}'::text[],
  'anon no ve nada en medical ni en avatars, ni lista logos');
reset role;

-- Control final: lo que nadie debía tocar sigue ahí (solo lo de este test: la base local puede tener más).
select is(
  (select array_agg(name order by name) from storage.objects where bucket_id in ('medical', 'avatars')
    and (name like :'gym_a' || '/%' or name like '_0000000-0000-4000-8000-000000000003/%') and name not like '%/rec.bin'
    and name not in (:'tope_3', :'tope_4')),
  (select array_agg(n order by n) from unnest(array[:'apto_own', :'apto_other', 'a0000000-0000-4000-8000-000000000003/foto.jpg']) n),
  'quedan los dos aptos y la foto de Ana; del socio, nada');

select * from finish();
rollback;
