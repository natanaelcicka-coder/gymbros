-- Cuarta auditoría (25/11) B9: «En riesgo» lista a quien tiene el plan al día y dejó de venir. No entran
-- las fichas cargadas hace menos de N días (antes: «Nunca vino» desde el primer día) ni los morosos.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(4);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000471', 'en-riesgo@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000471","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000471","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap En Riesgo', 'tap-en-riesgo', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
select id as branch from public.gym_branches where gym_id = :'gym' \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as monthly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'monthly', 30000, :'today'::date - 90);
-- Tres fichas de hace dos meses y una cargada hoy (el ajuste del gimnasio es de 10 días sin venir).
insert into public.gym_members (gym_id, display_name, source, status, created_at)
values (:'gym', 'Dejó de venir', 'manual', 'active', now() - interval '60 days') returning id as m_risk \gset
insert into public.gym_members (gym_id, display_name, source, status, created_at)
values (:'gym', 'Viene', 'manual', 'active', now() - interval '60 days') returning id as m_comes \gset
insert into public.gym_members (gym_id, display_name, source, status, created_at)
values (:'gym', 'Morosa', 'manual', 'active', now() - interval '60 days') returning id as m_owes \gset
insert into public.gym_members (gym_id, display_name, source, status)
values (:'gym', 'Nueva', 'manual', 'active') returning id as m_new \gset

-- Todas con plan activo. Pagan la cuota todas menos la morosa (alta hace 40 días: dos cuotas vencidas).
set local role authenticated;
select public.create_membership(:'gym', :'m_risk', :'monthly', :'today'::date);
select public.create_membership(:'gym', :'m_comes', :'monthly', :'today'::date);
select public.create_membership(:'gym', :'m_new', :'monthly', :'today'::date);
select public.create_membership(:'gym', :'m_owes', :'monthly', :'today'::date - 40);
select public.register_payment(:'gym', :'m_risk', 30000, 'cash', now(), gen_random_uuid());
select public.register_payment(:'gym', :'m_comes', 30000, 'cash', now(), gen_random_uuid());
select public.register_payment(:'gym', :'m_new', 30000, 'cash', now(), gen_random_uuid());
reset role;
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
values (:'gym', :'branch', :'m_comes', 'manual', 'green', now() - interval '2 days');

set local role authenticated;
select is((select jsonb_agg(x ->> 'display_name') from jsonb_array_elements(public.list_at_risk(:'gym')) x),
  '["Dejó de venir"]'::jsonb,
  'en riesgo: solo quien tiene el plan al día y no viene; ni la ficha cargada hoy ni la morosa');
select is(public.list_debtors(:'gym') -> 'items' -> 0 ->> 'display_name', 'Morosa',
  'la morosa está en Morosos (no se repite en las dos listas)');
select is(jsonb_array_length(public.list_at_risk(:'gym', 30)), 1,
  'con 30 días sigue estando: la ficha tiene dos meses y nunca vino');
reset role;

-- Pasados los 10 días desde que se cargó, la ficha nueva que nunca vino sí está en riesgo.
update public.gym_members set created_at = now() - interval '11 days' where id = :'m_new';
set local role authenticated;
select is(jsonb_array_length(public.list_at_risk(:'gym')), 2,
  'a los 11 días de cargada y sin venir, la ficha nueva entra en la lista');

select * from finish();
rollback;
