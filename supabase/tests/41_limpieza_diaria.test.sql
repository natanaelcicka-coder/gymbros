-- Limpieza diaria (20261208000012): a los 180 días se borran la bandeja de avisos y los envíos ya resueltos
-- (enviados, salteados o fallidos); lo que sigue en la cola queda aunque sea viejo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(6);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f4100000-0000-4000-8000-000000000001', 'limpieza@tap.test', now(), 'authenticated', 'authenticated');

insert into public.notifications (user_id, template, dedupe_key, created_at) values
  ('f4100000-0000-4000-8000-000000000001', 'tap_cleanup.v1', 'tap41:aviso-viejo', now() - interval '181 days'),
  ('f4100000-0000-4000-8000-000000000001', 'tap_cleanup.v1', 'tap41:aviso-reciente', now() - interval '179 days');
insert into public.notification_deliveries (user_id, channel, template, status, dedupe_key, created_at) values
  ('f4100000-0000-4000-8000-000000000001', 'email', 'tap_cleanup.v1', 'failed',  'tap41:fallido-viejo',   now() - interval '181 days'),
  ('f4100000-0000-4000-8000-000000000001', 'email', 'tap_cleanup.v1', 'failed',  'tap41:fallido-reciente', now() - interval '179 days'),
  ('f4100000-0000-4000-8000-000000000001', 'email', 'tap_cleanup.v1', 'sent',    'tap41:enviado-viejo',   now() - interval '181 days'),
  ('f4100000-0000-4000-8000-000000000001', 'push',  'tap_cleanup.v1', 'pending', 'tap41:pendiente-viejo', now() - interval '181 days'),
  ('f4100000-0000-4000-8000-000000000001', 'push',  'tap_cleanup.v1', 'sending', 'tap41:enviando-viejo',  now() - interval '181 days');

select private.job_cleanup();

select is((select count(*)::int from public.notifications where dedupe_key = 'tap41:aviso-viejo'), 0,
  'borra de la bandeja el aviso de hace más de 180 días');
select is((select count(*)::int from public.notifications where dedupe_key = 'tap41:aviso-reciente'), 1,
  'deja en la bandeja el aviso de hace menos de 180 días');
select is((select count(*)::int from public.notification_deliveries where dedupe_key = 'tap41:fallido-viejo'), 0,
  'borra el envío fallido de hace más de 180 días');
select is((select count(*)::int from public.notification_deliveries where dedupe_key = 'tap41:fallido-reciente'), 1,
  'deja el envío fallido reciente');
select is((select count(*)::int from public.notification_deliveries where dedupe_key = 'tap41:enviado-viejo'), 0,
  'sigue borrando los envíos ya hechos de hace más de 180 días');
select is(
  (select array_agg(dedupe_key order by dedupe_key) from public.notification_deliveries
    where dedupe_key in ('tap41:pendiente-viejo', 'tap41:enviando-viejo')),
  array['tap41:enviando-viejo', 'tap41:pendiente-viejo'],
  'lo que sigue en la cola no se borra aunque sea viejo');

select * from finish();
rollback;
