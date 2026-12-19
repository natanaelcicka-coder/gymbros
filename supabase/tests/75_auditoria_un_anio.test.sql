-- Auditoría de un año (20261213050001): la tarea nocturna borra audit_logs de más de un año y deja lo de 364 días.
-- Fuera de la tarea la tabla sigue sin admitir borrados ni cambios, y authenticated no borra nada.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(12);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f7500000-0000-4000-8000-000000000001', 'super-auditoria@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('f7500000-0000-4000-8000-000000000001', 'superadmin');
\set sup '{"sub":"f7500000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

insert into public.audit_logs (occurred_at, actor_kind, action) values
  (now() - interval '366 days', 'system', 'tap.purga_vieja'),
  (now() - interval '2 years', 'system', 'tap.purga_vieja'),
  (now() - interval '364 days', 'system', 'tap.purga_nueva');

-- 1. authenticated, aunque sea superadmin con 2FA, no borra ni corre la tarea.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok($$ delete from public.audit_logs where action like 'tap.purga_%' $$,
  '42501', null, 'authenticated no borra auditoría');
select throws_ok($$ select private.job_purge_audit_logs() $$,
  '42501', null, 'authenticated no corre la tarea de borrado');
reset role;

-- 2. Sin la tarea, ni el dueño de la base borra o cambia auditoría, aunque sea vieja.
select throws_ok($$ delete from public.audit_logs where action = 'tap.purga_vieja' $$,
  'P0001', 'IMMUTABLE_ROW', 'sin la marca de la tarea no se borra auditoría vieja');
select throws_ok($$ truncate public.audit_logs $$, 'P0001', 'IMMUTABLE_ROW', 'truncate sigue prohibido');

-- 3. Prender la marca a mano no abre la puerta: solo deja borrar lo de más de un año, y nunca cambiar.
select set_config('gymbros.purge_audit_logs', 'on', true);
select throws_ok($$ delete from public.audit_logs where action = 'tap.purga_nueva' $$,
  'P0001', 'IMMUTABLE_ROW', 'con la marca, lo de 364 días no se borra');
select throws_ok($$ update public.audit_logs set reason = 'cambio' where action = 'tap.purga_vieja' $$,
  'P0001', 'IMMUTABLE_ROW', 'con la marca, una fila tampoco se cambia');
select set_config('gymbros.purge_audit_logs', 'off', true);

-- 4. La tarea borra lo de más de un año y deja lo de 364 días.
select lives_ok($$ select private.job_purge_audit_logs() $$, 'la tarea corre');
select is((select array_agg(action order by action) from public.audit_logs where action like 'tap.purga_%'),
  array['tap.purga_nueva'], 'borra lo de más de un año y deja lo de 364 días');
select ok((select ok and processed >= 2 from public.job_runs where job = 'purge_audit_logs' order by id desc limit 1),
  'queda en job_runs con lo que borró');
select isnt(current_setting('gymbros.purge_audit_logs', true), 'on', 'la marca no queda prendida después de la tarea');
select throws_ok($$ delete from public.audit_logs where action = 'tap.purga_nueva' $$,
  'P0001', 'IMMUTABLE_ROW', 'después de la tarea la tabla vuelve a ser de solo inserción');

-- 5. pg_cron la corre cada noche.
select is((select schedule from cron.job where jobname = 'gymbros-purge-audit-logs'), '15 5 * * *',
  'pg_cron la programa todas las noches');

select * from finish();
rollback;
