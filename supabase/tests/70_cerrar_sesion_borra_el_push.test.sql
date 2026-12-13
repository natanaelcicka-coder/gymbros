-- Decisión del dueño 13/12 (20261213030002): al cerrar sesión se borra la suscripción push de ese navegador,
-- solo si es de quien cierra la sesión.
begin;
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000701', 'push-a70@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000702', 'push-b70@tap.test', now(), 'authenticated', 'authenticated');

\set cuenta_a '{"sub":"d0000000-0000-4000-8000-000000000701","aal":"aal1","role":"authenticated"}'
\set cuenta_b '{"sub":"d0000000-0000-4000-8000-000000000702","aal":"aal1","role":"authenticated"}'
\set sin_sesion '{"role":"authenticated"}'
\set endpoint 'https://fcm.googleapis.com/fcm/send/tap70'

set local role authenticated;
select set_config('request.jwt.claims', :'cuenta_a', true);
select public.save_push_subscription(:'endpoint', repeat('P', 60), 'secreto-70');

select set_config('request.jwt.claims', :'cuenta_b', true);
select lives_ok(format('select public.delete_my_push_subscription(%L)', :'endpoint'),
  'otra cuenta que cierra sesión no falla');
reset role;
select is((select user_id from public.push_subscriptions where endpoint = :'endpoint'),
  'd0000000-0000-4000-8000-000000000701'::uuid, 'pero no borra la suscripción ajena');

set local role authenticated;
select set_config('request.jwt.claims', :'cuenta_a', true);
select lives_ok(format('select public.delete_my_push_subscription(%L)', :'endpoint'), 'la dueña cierra sesión');
reset role;
select is((select count(*)::int from public.push_subscriptions where endpoint = :'endpoint'), 0,
  'y ese navegador ya no recibe avisos');

set local role authenticated;
select throws_ok(format('select public.delete_my_push_subscription(%L)', 'http://inseguro'),
  'P0001', 'INVALID_INPUT', 'el endpoint se valida');
select set_config('request.jwt.claims', :'sin_sesion', true);
select throws_ok(format('select public.delete_my_push_subscription(%L)', :'endpoint'),
  'P0001', 'UNAUTHENTICATED', 'sin sesión no borra nada');
reset role;

-- "Cerrar sesión en todos los dispositivos": se cortan todas las suscripciones de la cuenta, no las de otra.
set local role authenticated;
select set_config('request.jwt.claims', :'cuenta_a', true);
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-celu70', repeat('P', 60), 'secreto-s1');
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-pc70', repeat('P', 60), 'secreto-s2');
select set_config('request.jwt.claims', :'cuenta_b', true);
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-otra70', repeat('P', 60), 'secreto-s3');
select set_config('request.jwt.claims', :'cuenta_a', true);
select lives_ok('select public.delete_my_push_subscriptions()', 'cierra sesión en todos los dispositivos');
reset role;
select is((select array_agg(endpoint) from public.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/t-%70'),
  array['https://fcm.googleapis.com/fcm/send/t-otra70'], 'el celular y la pc dejan de recibir avisos; la otra cuenta sigue');

select * from finish();
rollback;
