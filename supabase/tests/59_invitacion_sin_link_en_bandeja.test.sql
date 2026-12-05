-- Seguridad (20261211000001): el link de la invitación personal ('/i/<token>') no queda en la bandeja de salida
-- cuando el aviso ya no se va a mandar. Mientras se reintenta, el worker lo sigue necesitando.
begin;
select plan(5);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f5900000-0000-4000-8000-000000000001', 'avisos59@tap.test', now(), 'authenticated', 'authenticated');

insert into public.notification_deliveries (user_id, channel, template, payload, dedupe_key) values
  ('f5900000-0000-4000-8000-000000000001', 'email', 'member_invite.v1', '{"path":"/i/tok-a","gym_name":"G"}', 'tap59:sent'),
  ('f5900000-0000-4000-8000-000000000001', 'email', 'member_invite.v1', '{"path":"/i/tok-b","gym_name":"G"}', 'tap59:retry'),
  ('f5900000-0000-4000-8000-000000000001', 'email', 'member_invite.v1', '{"path":"/i/tok-c","gym_name":"G"}', 'tap59:final'),
  ('f5900000-0000-4000-8000-000000000001', 'email', 'tap_otro.v1',      '{"path":"/avisos"}',                  'tap59:otro');
update public.notification_deliveries set attempts = 5 where dedupe_key = 'tap59:final';

select public.svc_complete_delivery((select id from public.notification_deliveries where dedupe_key = 'tap59:sent'), 'sent', 'msg-59');
select is((select payload from public.notification_deliveries where dedupe_key = 'tap59:sent'), '{"gym_name":"G"}'::jsonb,
  'enviada: el link con el token se borra y el resto del payload queda');

select public.svc_complete_delivery((select id from public.notification_deliveries where dedupe_key = 'tap59:retry'), 'failed', null, 'x');
select is((select row(status, payload ? 'path')::text from public.notification_deliveries where dedupe_key = 'tap59:retry'),
  row('pending', true)::text, 'falla con intentos de sobra: vuelve a pendiente y conserva el link para reintentar');

select public.svc_complete_delivery((select id from public.notification_deliveries where dedupe_key = 'tap59:retry'), 'skipped');
select ok(not (select payload ? 'path' from public.notification_deliveries where dedupe_key = 'tap59:retry'),
  'salteada: el link se borra');

select public.svc_complete_delivery((select id from public.notification_deliveries where dedupe_key = 'tap59:final'), 'failed', null, 'x');
select is((select row(status, payload ? 'path')::text from public.notification_deliveries where dedupe_key = 'tap59:final'),
  row('failed', false)::text, 'fallida sin más intentos: el link se borra');

select public.svc_complete_delivery((select id from public.notification_deliveries where dedupe_key = 'tap59:otro'), 'sent');
select ok((select payload ? 'path' from public.notification_deliveries where dedupe_key = 'tap59:otro'),
  'otros avisos conservan su path');

select * from finish();
rollback;
