-- Seguridad (20261211000003): el apto lo sube el servidor con el cliente secreto. Antes, check_medical_upload
-- confirma con la sesión de quien registra lo que antes exigía la política de Storage: dueño o recepción de ESE
-- gimnasio, el apto en el plan y un socio de ahí. La política se borró en 20261211000004 (la prueba 03_storage).
begin;
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f6100000-0000-4000-8000-000000000001', 'duena61@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6100000-0000-4000-8000-000000000002', 'recep61@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6100000-0000-4000-8000-000000000003', 'profe61@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6100000-0000-4000-8000-000000000004', 'otra61@tap.test',  now(), 'authenticated', 'authenticated');
insert into public.organizations (id, name, created_by) values
  ('f6100000-0000-4000-8000-0000000000b1', 'Org 61', 'f6100000-0000-4000-8000-000000000001'),
  ('f6100000-0000-4000-8000-0000000000b2', 'Org 61 B', 'f6100000-0000-4000-8000-000000000004');
insert into public.gyms (id, organization_id, slug, name, created_by) values
  ('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000b1', 'tap-61', 'Tap 61', 'f6100000-0000-4000-8000-000000000001'),
  ('f6100000-0000-4000-8000-0000000000a2', 'f6100000-0000-4000-8000-0000000000b2', 'tap-61-b', 'Tap 61 B', 'f6100000-0000-4000-8000-000000000004');
insert into public.gym_saas_subscriptions (gym_id, plan_code) values
  ('f6100000-0000-4000-8000-0000000000a1', 'estandar'), ('f6100000-0000-4000-8000-0000000000a2', 'estandar');
insert into public.gym_staff (gym_id, user_id, role) values
  ('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-000000000001', 'owner'),
  ('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-000000000002', 'reception'),
  ('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-000000000003', 'trainer'),
  ('f6100000-0000-4000-8000-0000000000a2', 'f6100000-0000-4000-8000-000000000004', 'owner');
insert into public.gym_members (id, gym_id, display_name, source) values
  ('f6100000-0000-4000-8000-0000000000d1', 'f6100000-0000-4000-8000-0000000000a1', 'Socia 61', 'manual'),
  ('f6100000-0000-4000-8000-0000000000d2', 'f6100000-0000-4000-8000-0000000000a2', 'Socia 61 B', 'manual');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6100000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select lives_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000d1') $$,
  'recepción puede subir el apto de una socia de su gimnasio');
select throws_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000d2') $$,
  'P0001', 'NOT_FOUND', 'no con la socia de otro gimnasio en la ruta');
select throws_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a2', 'f6100000-0000-4000-8000-0000000000d2') $$,
  'P0001', 'FORBIDDEN', 'ni en otro gimnasio');
select set_config('request.jwt.claims', '{"sub":"f6100000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select lives_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000d1') $$,
  'la dueña también');
select set_config('request.jwt.claims', '{"sub":"f6100000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}', true);
select throws_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000d1') $$,
  'P0001', 'FORBIDDEN', 'el entrenador no sube aptos');
reset role;
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = 'f6100000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6100000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select throws_ok($$ select public.check_medical_upload('f6100000-0000-4000-8000-0000000000a1', 'f6100000-0000-4000-8000-0000000000d1') $$,
  'P0001', 'FEATURE_NOT_IN_PLAN', 'sin el apto en el plan no se sube');
reset role;
select ok(not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'medical_insert_staff')
          or not exists (select 1 from pg_namespace where nspname = 'storage'),
  'la sesión ya no tiene política para subir al bucket medical');

select * from finish();
rollback;
