-- Tareas del servidor que nadie probaba. Baja programada (private.job_end_memberships, 20261110000008):
-- la tarea nocturna cierra la membresía cuando llega la fecha de baja, no antes.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(5);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000581', 'baja-programada@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000581","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000581","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Baja Programada', 'tap-baja-programada', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 30000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Se va', 'manual', 'active')
returning id as mb \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Se queda', 'manual', 'active')
returning id as mq \gset

-- Dos altas de hace 10 días; una pide la baja para dentro de 5.
set local role authenticated;
select public.create_membership(:'gym', :'mb', :'plan', :'today'::date - 10) as ms_b \gset
select public.create_membership(:'gym', :'mq', :'plan', :'today'::date - 10) as ms_q \gset
select public.cancel_membership(:'gym', :'ms_b', :'today'::date + 5, 'Se muda de barrio');
reset role;

select private.job_end_memberships();
select is((select status from public.memberships where id = :'ms_b'), 'active',
  'antes de la fecha de baja la tarea no cierra la membresía');

-- Llega el día. El reloj no se puede adelantar: se corre la fecha de baja a hoy, que es lo que ve la tarea esa noche.
update public.memberships set cancel_effective_date = :'today' where id = :'ms_b';
select private.job_end_memberships();
select is((select status from public.memberships where id = :'ms_b'), 'ended',
  'el día de la baja la tarea cierra la membresía');
select ok((select ended_at is not null from public.memberships where id = :'ms_b'), 'y anota cuándo se cerró');
select is((select status from public.memberships where id = :'ms_q'), 'active',
  'la membresía sin baja programada no se toca');
select ok((select ok and processed = 1 from public.job_runs where job = 'end_memberships' order by id desc limit 1),
  'la corrida queda registrada sin errores y con una sola membresía cerrada');

select * from finish();
rollback;
