-- Auditoría 4 · B10 (20261209070001): un aviso que Resend rechaza por la cuenta ('deferred') vuelve a pendiente
-- sin gastar un intento ni correr su fecha, y el lote se arma parejo entre email y push.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(12);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f5600000-0000-4000-8000-000000000001', 'avisos56@tap.test', now(), 'authenticated', 'authenticated');

-- Emails viejos (los más viejos de la cola) y un push más nuevo.
insert into public.notification_deliveries (user_id, channel, template, dedupe_key, not_before) values
  ('f5600000-0000-4000-8000-000000000001', 'email', 'tap_deferred.v1', 'tap56:email-1', now() - interval '4 hours'),
  ('f5600000-0000-4000-8000-000000000001', 'email', 'tap_deferred.v1', 'tap56:email-2', now() - interval '3 hours'),
  ('f5600000-0000-4000-8000-000000000001', 'email', 'tap_deferred.v1', 'tap56:email-3', now() - interval '2 hours'),
  ('f5600000-0000-4000-8000-000000000001', 'push',  'tap_deferred.v1', 'tap56:push',    now() - interval '1 hour');

-- 1 · El lote reparte entre canales: con dos lugares entran el email más viejo y el push, no dos emails.
select set_eq(
  $$ select dedupe_key from public.svc_claim_deliveries(2) $$,
  array['tap56:email-1', 'tap56:push'],
  'el lote toma el más viejo de cada canal: los emails trabados no dejan afuera al push');
select is((select attempts from public.notification_deliveries where dedupe_key = 'tap56:email-1'), 1,
  'reclamar gasta un intento');

-- 2 · deferred: pendiente y trabado un minuto, con el intento devuelto y la misma fecha.
select public.svc_complete_delivery(
  (select id from public.notification_deliveries where dedupe_key = 'tap56:email-1'),
  'deferred', null, 'resend: daily_quota_exceeded');
select is(
  (select row(status, attempts, locked_until between now() + interval '59 seconds' and now() + interval '61 seconds', last_error)::text
     from public.notification_deliveries where dedupe_key = 'tap56:email-1'),
  row('pending', 0, true, 'resend: daily_quota_exceeded')::text,
  'deferred vuelve a pendiente, devuelve el intento, lo traba un minuto y guarda el motivo');
select ok(
  (select not_before < now() - interval '3 hours' from public.notification_deliveries where dedupe_key = 'tap56:email-1'),
  'deferred no corre la fecha: /estado lo sigue contando como atrasado');
-- Sin la traba, el lote siguiente de la misma corrida volvía a traer el email y el worker tenía que cortar.
select ok(
  not exists (select 1 from public.svc_claim_deliveries(200) d where d.dedupe_key = 'tap56:email-1'),
  'el lote siguiente de la misma corrida no vuelve a traer el email postergado');

-- 3 · Postergado muchas veces no llega nunca a fallido (con failed, al quinto intento quedaba perdido).
do $$
declare v_id uuid := (select id from public.notification_deliveries where dedupe_key = 'tap56:email-1');
begin
  for i in 1..8 loop
    update public.notification_deliveries set locked_until = now() - interval '1 second' where id = v_id; -- pasó el minuto
    perform public.svc_claim_deliveries(200);
    perform public.svc_complete_delivery(v_id, 'deferred', null, 'resend: invalid_api_key');
  end loop;
end $$;
select is(
  (select row(status, attempts)::text from public.notification_deliveries where dedupe_key = 'tap56:email-1'),
  row('pending', 0)::text,
  'después de 8 corridas postergado sigue pendiente y con los 5 intentos enteros');
select ok(
  not exists (select 1 from public.svc_claim_deliveries(200) d where d.dedupe_key = 'tap56:email-1'),
  'durante el minuto de traba no se vuelve a tomar');
update public.notification_deliveries set locked_until = now() - interval '1 second' where dedupe_key = 'tap56:email-1';
select ok(
  exists (select 1 from public.svc_claim_deliveries(200) d where d.dedupe_key = 'tap56:email-1'),
  'y vencida la traba se vuelve a tomar en la corrida siguiente');

-- 3b · Un postergado que tenía que salir hace más de 24 horas vence: ya no sale días después con datos viejos.
insert into public.notification_deliveries (user_id, channel, template, dedupe_key, not_before) values
  ('f5600000-0000-4000-8000-000000000001', 'email', 'tap_deferred.v1', 'tap56:email-viejo', now() - interval '25 hours');
select public.svc_complete_delivery(
  (select id from public.notification_deliveries where dedupe_key = 'tap56:email-viejo'),
  'deferred', null, 'resend: monthly_quota_exceeded');
select is(
  (select row(status, locked_until is null, last_error)::text
     from public.notification_deliveries where dedupe_key = 'tap56:email-viejo'),
  row('failed', true, 'resend: monthly_quota_exceeded')::text,
  'un postergado de más de 24 horas queda fallido y no se reintenta');

-- 4 · failed sigue como estaba: gasta el intento y espera intentos² minutos.
select public.svc_complete_delivery(
  (select id from public.notification_deliveries where dedupe_key = 'tap56:email-1'), 'failed', null, 'resend: rate_limit_exceeded');
select is(
  (select row(status, attempts, not_before > now())::text
     from public.notification_deliveries where dedupe_key = 'tap56:email-1'),
  row('pending', 1, true)::text,
  'failed sigue gastando el intento y corriendo la fecha');

-- 5 · Los demás estados y la validación no cambian.
select public.svc_complete_delivery(
  (select id from public.notification_deliveries where dedupe_key = 'tap56:push'), 'sent', 'msg-1');
select is(
  (select row(status, attempts, sent_at is not null)::text
     from public.notification_deliveries where dedupe_key = 'tap56:push'),
  row('sent', 1, true)::text,
  'sent no devuelve el intento');
select throws_ok(
  format('select public.svc_complete_delivery(%L, %L)',
    (select id from public.notification_deliveries where dedupe_key = 'tap56:email-2'), 'cualquiera'),
  'P0001', 'INVALID_INPUT', 'un estado desconocido se rechaza');

select * from finish();
rollback;
