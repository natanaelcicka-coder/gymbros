-- Medidas corporales (20261210000001): son de la persona. Solo ella las lee y las escribe; ni otra persona,
-- ni el staff de su gimnasio, ni la Admin, ni anon. El contenido llega cifrado y la base solo valida el formato.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(59);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('e2700000-0000-4000-8000-000000000001', 'socia-medidas@tap.test', now(), 'authenticated', 'authenticated'),
  ('e2700000-0000-4000-8000-000000000002', 'otra-medidas@tap.test', now(), 'authenticated', 'authenticated'),
  ('e2700000-0000-4000-8000-000000000003', 'duena-medidas@tap.test', now(), 'authenticated', 'authenticated'),
  ('e2700000-0000-4000-8000-000000000004', 'profe-medidas@tap.test', now(), 'authenticated', 'authenticated'),
  ('e2700000-0000-4000-8000-000000000005', 'admin-medidas@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('e2700000-0000-4000-8000-000000000005', 'readonly');

\set a     '{"sub":"e2700000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}'
\set b     '{"sub":"e2700000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}'
\set owner '{"sub":"e2700000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}'
\set profe '{"sub":"e2700000-0000-4000-8000-000000000004","aal":"aal2","role":"authenticated"}'
\set admin '{"sub":"e2700000-0000-4000-8000-000000000005","aal":"aal2","role":"authenticated"}'

-- Un gimnasio donde A es socia, con su dueña y un entrenador.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e2700000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', :'owner', true);
select public.create_gym('Tap Medidas', 'tap-medidas', 'Central') as gym \gset
reset role;
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'e2700000-0000-4000-8000-000000000004', 'trainer');
insert into public.gym_members (gym_id, display_name, source, status, user_id)
values (:'gym', 'Socia', 'manual', 'active', 'e2700000-0000-4000-8000-000000000001');

-- 3. anon: ni las RPC ni las tablas.
select is(
  (select array_agg(has_function_privilege('anon', p.oid, 'EXECUTE') order by p.proname)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname ~ '^(set|give|withdraw|log|delete)_my_body_'),
  array[false, false, false, false, false, false], 'anon no ejecuta ninguna de las seis RPC de medidas');
select ok(not has_table_privilege('anon', 'public.body_profiles', 'SELECT')
          and not has_table_privilege('anon', 'public.body_measurements', 'SELECT'), 'anon no lee las tablas');
set local role anon;
select throws_ok($$ select * from public.body_measurements $$, '42501', null, 'anon: el select falla');
select throws_ok($$ select public.log_my_body_measurement('v1:k1:n:c:t') $$, '42501', null, 'anon: la RPC falla');
reset role;

-- 4. authenticated no escribe directo.
select is(
  (select count(*)::int from unnest(array['public.body_profiles', 'public.body_measurements']) t,
          unnest(array['INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege('authenticated', t, p)),
  0, 'authenticated no tiene insert, update ni delete sobre las tablas');
set local role authenticated;

-- Una sesión sin usuario (token sin sub) no pasa de la primera línea de ninguna RPC.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.set_my_body_sex('v1:k1:nf:cf:tf') $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no elige figura');
select throws_ok($$ select public.give_my_body_consent(1::smallint) $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no da el consentimiento');
select throws_ok($$ select public.withdraw_my_body_consent() $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no lo retira');
select throws_ok($$ select public.set_my_body_reminder(1::smallint) $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no cambia el recordatorio');
select throws_ok($$ select public.log_my_body_measurement('v1:k1:n:c:t') $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no carga');
select throws_ok($$ select public.delete_my_body_measurement(gen_random_uuid()) $$, 'P0001', 'UNAUTHENTICATED', 'sin usuario: no borra');

select set_config('request.jwt.claims', :'a', true);
select throws_ok($$ insert into public.body_measurements (user_id, measured_on, payload_encrypted)
                    values ('e2700000-0000-4000-8000-000000000001', current_date, 'v1:k1:n:c:t') $$,
  '42501', null, 'el insert directo falla');
select throws_ok($$ update public.body_measurements set payload_encrypted = 'v1:k1:n:c:t' $$, '42501', null, 'el update directo falla');
select throws_ok($$ delete from public.body_measurements $$, '42501', null, 'el delete directo falla');

-- 10. Figura y recordatorio. La figura llega cifrada (20261214000001): el texto en claro no entra.
select throws_ok($$ select public.set_my_body_sex('female') $$, 'P0001', 'INVALID_INPUT', 'la figura en claro se rechaza');
select throws_ok($$ select public.set_my_body_sex(null) $$, 'P0001', 'INVALID_INPUT', 'la figura no puede faltar');
select throws_ok($$ select public.give_my_body_consent(1::smallint) $$, 'P0001', 'NOT_FOUND', 'sin figura elegida no hay consentimiento');
select public.set_my_body_sex('v1:k1:nf:cf:tf');
select throws_ok($$ select public.set_my_body_reminder(3::smallint) $$, 'P0001', 'INVALID_INPUT', 'el recordatorio es cada 1 o 2 meses');
select public.set_my_body_reminder(2::smallint);
select is((select row(sex, sex_encrypted, reminder_months, consent_version)::text from public.body_profiles), '(,v1:k1:nf:cf:tf,2,)',
  'elegir figura y recordatorio no da el consentimiento');

-- 5. Sin consentimiento no se carga nada.
select throws_ok($$ select public.log_my_body_measurement('v1:k1:n1:c1:t1') $$, 'P0001', 'BODY_CONSENT_REQUIRED',
  'sin consentimiento no se guarda una medición');
select public.give_my_body_consent(1::smallint);

-- Repetir la misma versión no mueve la fecha ni audita de nuevo; una versión nueva sí.
reset role;
update public.body_profiles set consent_at = now() - interval '1 day' where user_id = 'e2700000-0000-4000-8000-000000000001';
set local role authenticated;
select public.give_my_body_consent(1::smallint);
select is((select row(consent_version, consent_at = now() - interval '1 day')::text from public.body_profiles), '(1,t)',
  'repetir la misma versión no mueve la fecha del consentimiento');
select public.give_my_body_consent(2::smallint);
select is((select row(consent_version, consent_at = now())::text from public.body_profiles), '(2,t)',
  'aceptar una versión nueva del texto guarda la versión y la fecha');

-- 6. Cifrado mal formado. El tope es 2000 justo: 2001 no entra.
select throws_ok($$ select public.log_my_body_measurement('hola') $$, 'P0001', 'INVALID_INPUT', 'texto en claro: rechazado');
select throws_ok($$ select public.log_my_body_measurement('v1:x') $$, 'P0001', 'INVALID_INPUT', 'cifrado incompleto: rechazado');
select throws_ok(format('select public.log_my_body_measurement(%L)', 'v1:k1:n:' || repeat('a', 1991) || ':t'),
  'P0001', 'INVALID_INPUT', 'más de 2000 caracteres: rechazado');

-- 7. Fechas. Diez años justos entra; un día más, no.
select throws_ok(format('select public.log_my_body_measurement(%L, %L)', 'v1:k1:n:c:t', current_date + 1),
  'P0001', 'INVALID_INPUT', 'no se carga una medición de mañana');
select throws_ok(format('select public.log_my_body_measurement(%L, %L)', 'v1:k1:n:c:t', (current_date - interval '11 years')::date),
  'P0001', 'INVALID_INPUT', 'ni una de hace 11 años');
select throws_ok(format('select public.log_my_body_measurement(%L, %L)', 'v1:k1:n:c:t', (current_date - interval '10 years')::date - 1),
  'P0001', 'INVALID_INPUT', 'ni una de hace 10 años y un día');
select lives_ok(format('select public.log_my_body_measurement(%L, %L)', 'v1:k1:n:' || repeat('a', 1990) || ':t',
                       (current_date - interval '10 years')::date),
  'entran un cifrado de 2000 caracteres justos y una fecha de hace 10 años justos');

-- 8. Un registro por día: el segundo reemplaza al primero.
select public.log_my_body_measurement('v1:k1:n1:c1:t1') as id_a1 \gset
select public.log_my_body_measurement('v1:k1:n2:c2:t2') as id_a2 \gset
select is(:'id_a2'::uuid, :'id_a1'::uuid, 'cargar dos veces el mismo día devuelve el mismo registro');
select is((select array_agg(payload_encrypted) from public.body_measurements where measured_on = current_date),
  array['v1:k1:n2:c2:t2'], 'queda una sola fila ese día, con el último cifrado');
select public.log_my_body_measurement('v1:k1:n3:c3:t3', current_date - 1);

-- La figura no se cambia: otra da ALREADY_EXISTS sin tocar nada. La base no compara cifrados: con figura guardada
-- dice ALREADY_EXISTS siempre, y el servidor descifra la guardada para ver si era la misma (reintentar el alta).
select throws_ok($$ select public.set_my_body_sex('v1:k1:nm:cm:tm') $$, 'P0001', 'ALREADY_EXISTS', 'la figura elegida no se cambia');
select throws_ok($$ select public.set_my_body_sex('v1:k1:nf:cf:tf') $$, 'P0001', 'ALREADY_EXISTS', 'ni con el mismo cifrado: decide el servidor');
select is((select row(sex_encrypted, consent_version, reminder_months)::text from public.body_profiles) || (select count(*) from public.body_measurements),
  '(v1:k1:nf:cf:tf,2,2)3', 'la figura, el consentimiento, el recordatorio y las tres mediciones siguen como estaban');

-- B carga la suya, el mismo día que A.
select set_config('request.jwt.claims', :'b', true);
select public.set_my_body_sex('v1:k1:nm:cm:tm');
select public.give_my_body_consent(1::smallint);
select public.log_my_body_measurement('v1:k1:nb:cb:tb') as id_b \gset

-- 1. Cada una lee solo lo suyo.
select is((select array_agg(payload_encrypted) from public.body_measurements), array['v1:k1:nb:cb:tb'], 'B ve solo su medición');
select is((select array_agg(consent_version) from public.body_profiles), array[1::smallint], 'y solo su perfil');
select set_config('request.jwt.claims', :'a', true);
select is(array[(select count(*)::int from public.body_measurements), (select count(*)::int from public.body_profiles),
                (select count(*)::int from public.body_measurements where id = :'id_b')],
  array[3, 1, 0], 'A ve sus tres mediciones y su figura, y ninguna fila de B');

-- 2. A no borra ni pisa una medición de B: cargar el mismo día reemplaza la suya, no la ajena.
select throws_ok(format('select public.delete_my_body_measurement(%L)', :'id_b'), 'P0001', 'NOT_FOUND',
  'A no borra una medición ajena');
select public.log_my_body_measurement('v1:k1:n9:c9:t9') as id_a3 \gset
select is(:'id_a3'::uuid, :'id_a1'::uuid, 'A vuelve a cargar hoy y reemplaza su propio registro');

-- 11. La dueña y el entrenador del gimnasio de A no ven nada.
select set_config('request.jwt.claims', :'owner', true);
select is((select count(*)::int from public.gym_members where user_id = 'e2700000-0000-4000-8000-000000000001'), 1,
  'control: la dueña ve la ficha de A');
select is((select count(*)::int from public.body_measurements) + (select count(*)::int from public.body_profiles), 0,
  'pero no sus medidas ni su figura');
select set_config('request.jwt.claims', :'profe', true);
select is((select count(*)::int from public.body_measurements) + (select count(*)::int from public.body_profiles), 0,
  'el entrenador tampoco');
reset role;
select is((select array_agg(payload_encrypted) from public.body_measurements where user_id = 'e2700000-0000-4000-8000-000000000002'),
  array['v1:k1:nb:cb:tb'], 'la medición de B sigue como estaba');

-- La Admin tampoco se entera de quién usa la función: la Auditoría no muestra las acciones body.%.
select is((select count(*)::int from public.audit_logs where action like 'body.%' and actor_id::text like 'e2700000-%'), 3,
  'control: hay tres consentimientos auditados');
set local role authenticated;
select set_config('request.jwt.claims', :'admin', true);
select is(public.admin_audit_search('body.', null, 100, 0), '[]'::jsonb, 'la Admin busca body. y no recibe nada');
select is((select array_agg(distinct e ->> 'action' like 'body.%') from jsonb_array_elements(public.admin_audit_search(null, null, 100, 0)) e),
  array[false], 'y la lista completa trae otras acciones, ninguna body.%');
select is((select count(*)::int from public.body_measurements) + (select count(*)::int from public.body_profiles), 0,
  'ni lee las tablas');

-- 9. Retirar el consentimiento borra lo de A y no lo de B.
select set_config('request.jwt.claims', :'a', true);
select public.withdraw_my_body_consent();
select throws_ok($$ select public.log_my_body_measurement('v1:k1:n4:c4:t4') $$, 'P0001', 'BODY_CONSENT_REQUIRED',
  'retirado el consentimiento, no se carga más');
-- Retirar de nuevo, o sin haber usado nunca la función, no hace nada ni audita.
select lives_ok($$ select public.withdraw_my_body_consent() $$, 'retirar dos veces no falla');
select set_config('request.jwt.claims', :'owner', true);
select lives_ok($$ select public.withdraw_my_body_consent() $$, 'retirar sin haber usado la función no falla');
reset role;
select is((select count(*)::int from public.body_measurements where user_id = 'e2700000-0000-4000-8000-000000000001'), 0,
  'retirar el consentimiento borra todas las mediciones de A');
select is((select count(*)::int from public.body_measurements where user_id = 'e2700000-0000-4000-8000-000000000002'), 1,
  'y ninguna de B');
select is((select row(sex_encrypted, consent_version, consent_at)::text from public.body_profiles
            where user_id = 'e2700000-0000-4000-8000-000000000001'), '(v1:k1:nf:cf:tf,,)', 'la figura queda, el consentimiento no');

-- Borrar lo propio anda aunque no haya consentimiento (una fila que hubiera quedado).
insert into public.body_measurements (user_id, measured_on, payload_encrypted)
values ('e2700000-0000-4000-8000-000000000001', current_date, 'v1:k1:n5:c5:t5') returning id as id_left \gset
set local role authenticated;
select set_config('request.jwt.claims', :'a', true);
select lives_ok(format('select public.delete_my_body_measurement(%L)', :'id_left'), 'borrar una medición propia no pide consentimiento');
reset role;

-- 12. Auditoría: solo lo que cambió (v1, v2 y un retiro), sin gimnasio y sin ningún valor.
select is((select array_agg(action || coalesce(':' || (metadata ->> 'version'), '') order by id) from public.audit_logs
            where actor_id = 'e2700000-0000-4000-8000-000000000001' and action like 'body.%'),
  array['body.consent_given:1', 'body.consent_given:2', 'body.consent_withdrawn'],
  'quedan auditados cada consentimiento dado y un solo retiro; repetir no suma filas');
select is((select count(*)::int from public.audit_logs
            where action like 'body.%' and actor_id = 'e2700000-0000-4000-8000-000000000003'),
  0, 'retirar sin consentimiento no deja un retiro falso en la auditoría');
select is((select count(*)::int from public.audit_logs
            where action like 'body.%' and actor_id::text like 'e2700000-%'
              and (gym_id is not null or reason is not null or metadata - 'version' <> '{}'::jsonb or metadata::text like '%v1:%')),
  0, 'la auditoría lleva solo la versión del texto: ni medidas ni cifrados');

-- Topes por hora: 30 cargas y 10 consentimientos (B ya gastó una de cada en esta ventana).
update public.rate_limits set hits = 30 where bucket = 'body_measurement:e2700000-0000-4000-8000-000000000002';
update public.rate_limits set hits = 10 where bucket = 'body_consent:e2700000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', :'b', true);
select throws_ok($$ select public.log_my_body_measurement('v1:k1:n6:c6:t6') $$, 'P0001', 'RATE_LIMITED', 'la carga 31 de la hora se frena');
select throws_ok($$ select public.give_my_body_consent(2::smallint) $$, 'P0001', 'RATE_LIMITED', 'el consentimiento 11 de la hora se frena');
reset role;

select * from finish();
rollback;
