-- Auditoría 4, A4 (20261209020002): el período que empieza dentro de una pausa no se cobra, así que la
-- pausa tiene que durar al menos la mitad de ese período. Decisión del dueño del 26/11: rechazar.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f4500000-0000-4000-8000-000000000001', 'dueno-pausa@tap.test', now(), 'authenticated', 'authenticated'),
  ('f4500000-0000-4000-8000-000000000002', 'recepcion-pausa@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4500000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f4500000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Pausa', 'tap-pausa-corta', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f4500000-0000-4000-8000-000000000002', 'reception');
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Trimestral', 'month', 3)
returning id as trimestral \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as mensual \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'trimestral', 90000, :'today'::date - 400), (:'gym', :'mensual', 30000, :'today'::date - 400);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Trimestral', 'manual', 'active')
returning id as tri \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Mensual', 'manual', 'active')
returning id as men \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Con pase', 'manual', 'active')
returning id as pase \gset

-- Trimestral desde hace 80 días: renueva dentro de 9 a 12 días. Mensual desde hace 20: renueva en 8 a 11.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4500000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_membership(:'gym', :'tri', :'trimestral', :'today'::date - 80) as ms_tri \gset
select public.create_membership(:'gym', :'men', :'mensual', :'today'::date - 20) as ms_men \gset
select public.create_membership(:'gym', :'pase', :'mensual', :'today'::date) as ms_pase \gset
select public.grant_free_pass(:'gym', :'ms_pase', :'today', 1);
reset role;
select private.period_start(:'today'::date - 20, 'month', 1, 1) as renueva \gset

-- La carga recepción, que no puede anular ni descontar cuotas.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4500000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_tri', :'today'::date + 5, :'today'::date + 20),
  'P0001', 'PAUSE_TOO_SHORT', 'trimestral: 15 días de pausa sobre la renovación no regalan el trimestre');
select throws_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_men', :'renueva', :'renueva'::date + 1),
  'P0001', 'PAUSE_TOO_SHORT', 'una pausa de un día sobre la renovación se rechaza');
reset role;
select is((select paused_from from public.memberships where id = :'ms_men'), null, 'la pausa rechazada no guarda nada');

set local role authenticated;
select lives_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_men', :'today'::date + 1, :'today'::date + 2),
  'una pausa corta que no toca ninguna renovación pasa');
-- Una pausa programada no se pisa: se reanuda primero.
select public.clear_membership_pause(:'gym', :'ms_men');
select lives_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_men', :'today'::date + 1, :'today'::date + 21),
  'mensual: 20 días de pausa que contienen la renovación pasan');
select lives_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_tri', :'today'::date + 5, :'today'::date + 60),
  'trimestral: 55 días de pausa (más de medio período) pasan');
-- El período de hoy no se cobra por el pase libre, pero el dueño puede quitar el pase: ahí la pausa de un
-- día regalaría el mes, porque ni quitar el pase ni reanudar reviven esa cuota.
select throws_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_pase', :'today', :'today'::date + 1),
  'P0001', 'PAUSE_TOO_SHORT', 'un período tapado por un pase libre también cuenta');
reset role;

select is((select metadata from public.audit_logs
            where action = 'membership.pause' and target_id = :'ms_men' order by id desc limit 1),
  jsonb_build_object('from', :'today'::date + 1, 'until', :'today'::date + 21, 'credit_allocations_released', 0),
  'la auditoría de la pausa guarda desde y hasta');

select * from finish();
rollback;
