-- Pastillas de Socios (20261124000001): filtrar por el semáforo de acceso en la base, no sobre una página.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(4);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('f1800000-0000-4000-8000-000000000001', 'dueno-semaforo@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1800000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f1800000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Semaforo', 'tap-semaforo-socios', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 30000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Verde', 'manual', 'active')
returning id as verde \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Amarillo', 'manual', 'active')
returning id as amarillo \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Rojo', 'manual', 'active');

set local role authenticated;
-- Verde: el plan arranca en 60 días y todavía no tiene cuota. Amarillo: la cuota vence hoy y no está paga.
-- Rojo: sin plan.
select public.create_membership(:'gym', :'verde', :'plan', :'today'::date + 60);
select public.create_membership(:'gym', :'amarillo', :'plan', :'today'::date);

select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'green')) x),
          '["Verde"]'::jsonb, 'Al día trae solo a los que están al día');
select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'yellow')) x),
          '["Amarillo"]'::jsonb, 'Vence pronto trae solo a los que vencen pronto');
select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'red')) x),
          '["Rojo"]'::jsonb, 'Vencida trae solo a los vencidos o sin plan');
select throws_ok(format($$ select public.search_gym_members(%L, null, null, 'active', 30, 0, 'azul') $$, :'gym'),
                 'P0001', 'INVALID_INPUT', 'un filtro desconocido se rechaza');
reset role;

select * from finish();
rollback;
