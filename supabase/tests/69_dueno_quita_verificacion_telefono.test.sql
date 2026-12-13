-- Decisión del dueño 13/12 (20261213030001): el dueño del gimnasio quita la verificación en persona que hizo su
-- gimnasio en la cuenta equivocada, y el dueño real del número deja de chocar con PHONE_TAKEN.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(13);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000691', 'dueno-a69@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000692', 'recepcion-a69@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000693', 'dueno-b69@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000694', 'equivocada69@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000695', 'real69@tap.test', now(), 'authenticated', 'authenticated');

\set duena_a   '{"sub":"d0000000-0000-4000-8000-000000000691","aal":"aal2","role":"authenticated"}'
\set recepcion '{"sub":"d0000000-0000-4000-8000-000000000692","aal":"aal2","role":"authenticated"}'
\set duena_b   '{"sub":"d0000000-0000-4000-8000-000000000693","aal":"aal2","role":"authenticated"}'
\set equivocada '{"sub":"d0000000-0000-4000-8000-000000000694","aal":"aal1","role":"authenticated"}'
\set real      '{"sub":"d0000000-0000-4000-8000-000000000695","aal":"aal1","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duena_a', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap 69 A', 'tap-69-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'duena_b', true);
select public.upsert_my_profile('Dueña B', true, 't1', 'p1');
select public.create_gym('Tap 69 B', 'tap-69-b', 'Central') as gym_b \gset
-- Las dos cuentas cargaron el mismo número (cargarlo sin verificar no se traba).
select set_config('request.jwt.claims', :'equivocada', true);
select public.set_my_phone('v1:x', repeat('6', 64), '6969');
select set_config('request.jwt.claims', :'real', true);
select public.set_my_phone('v1:x', repeat('6', 64), '6969');
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym_a', 'd0000000-0000-4000-8000-000000000692', 'reception');
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'd0000000-0000-4000-8000-000000000694', 'Equivocada', 'manual', 'active') returning id as ficha_equivocada \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'd0000000-0000-4000-8000-000000000695', 'Real', 'manual', 'active') returning id as ficha_real \gset
-- La cuenta equivocada también es socia de B.
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_b', 'd0000000-0000-4000-8000-000000000694', 'Equivocada en B', 'manual', 'active') returning id as ficha_b \gset

set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select lives_ok(format('select public.verify_member_phone_in_person(%L, %L)', :'gym_a', :'ficha_equivocada'),
  'la recepción verifica el número en la cuenta equivocada');
select throws_ok(format('select public.verify_member_phone_in_person(%L, %L)', :'gym_a', :'ficha_real'),
  'P0001', 'PHONE_TAKEN', 'el dueño real del número queda trabado');
select throws_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_a', :'ficha_equivocada'),
  'P0001', 'FORBIDDEN', 'la recepción no puede quitar la verificación');

select set_config('request.jwt.claims', :'duena_b', true);
select throws_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_b', :'ficha_b'),
  'P0001', 'PHONE_NOT_VERIFIED_HERE', 'otro gimnasio no quita la verificación que hizo A, ni con su propia ficha');
select throws_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_b', :'ficha_equivocada'),
  'P0001', 'NOT_FOUND', 'ni pasando una ficha de A como si fuera suya');
select throws_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_a', :'ficha_equivocada'),
  'P0001', 'FORBIDDEN', 'ni pidiéndolo en nombre de A');

-- La dueña de A lo destraba desde la ficha del dueño real (la que da PHONE_TAKEN).
select set_config('request.jwt.claims', :'duena_a', true);
select lives_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_a', :'ficha_real'),
  'la dueña quita la verificación que hizo su recepción');
reset role;
select is((select row(verified_at, verification_method, verified_by)::text from public.user_contacts
            where user_id = 'd0000000-0000-4000-8000-000000000694'),
  row(null::timestamptz, null::text, null::uuid)::text, 'la cuenta equivocada queda sin verificar');
select is((select row(gym_id, target_id, metadata ->> 'requested_from', actor_id)::text from public.audit_logs
            where action = 'contact.unverify_in_person'),
  row(:'gym_a'::uuid, :'ficha_equivocada'::uuid, :'ficha_real'::text, 'd0000000-0000-4000-8000-000000000691'::uuid)::text,
  'queda auditado solo con UUIDs');

set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select lives_ok(format('select public.verify_member_phone_in_person(%L, %L)', :'gym_a', :'ficha_real'),
  'después, la recepción verifica el número en la cuenta del dueño real');
reset role;
select ok((select verified_at is not null from public.user_contacts where user_id = 'd0000000-0000-4000-8000-000000000695'),
  'el dueño real queda con su teléfono verificado');

-- La que hizo la persona sola (por SMS) no se quita.
update public.user_contacts set verification_method = 'sms_otp' where user_id = 'd0000000-0000-4000-8000-000000000695';
set local role authenticated;
select set_config('request.jwt.claims', :'duena_a', true);
select throws_ok(format('select public.clear_member_phone_verification(%L, %L)', :'gym_a', :'ficha_real'),
  'P0001', 'PHONE_NOT_VERIFIED_HERE', 'una verificación que no hizo el gimnasio no se quita');
reset role;
select ok((select verified_at is not null from public.user_contacts where user_id = 'd0000000-0000-4000-8000-000000000695'),
  'y sigue verificada');

select * from finish();
rollback;
