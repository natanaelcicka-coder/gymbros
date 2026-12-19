-- Pastillas de Socios (20261124000001): filtrar por el semáforo de acceso en la base, no sobre una página.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(6);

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
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Futuro', 'manual', 'active')
returning id as futuro \gset

set local role authenticated;
-- Verde ya pagó. Futuro todavía no tiene un plan vigente.
select public.create_membership(:'gym', :'verde', :'plan', :'today'::date);
select public.register_payment(:'gym', :'verde', 30000, 'cash', now(), gen_random_uuid());
select public.create_membership(:'gym', :'futuro', :'plan', :'today'::date + 60);
select public.create_membership(:'gym', :'amarillo', :'plan', :'today'::date);

select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'green')) x),
          '["Verde"]'::jsonb, 'Al día trae solo a los que están al día');
select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'yellow')) x),
          '["Amarillo"]'::jsonb, 'Vence pronto trae solo a los que vencen pronto');
select is((select jsonb_agg(x->>'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'red')) x),
          '["Futuro","Rojo"]'::jsonb, 'Sin acceso incluye el plan que aún no empezó');
select throws_ok(format($$ select public.search_gym_members(%L, null, null, 'active', 30, 0, 'azul') $$, :'gym'),
                 'P0001', 'INVALID_INPUT', 'un filtro desconocido se rechaza');
reset role;

update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gym';
set local role authenticated;
select public.import_members_commit(:'gym', gen_random_uuid(), jsonb_build_array(jsonb_build_object(
  'row', 1, 'display_name', 'Con pago previo', 'decision', 'create',
  'plan_id', :'plan', 'next_due_date', :'today'::date + 60)));
reset role;
select id as prepaid from public.gym_members where gym_id = :'gym' and display_name = 'Con pago previo' \gset
select is(private.member_access_status(:'prepaid'), 'green', 'pagado hasta una fecha futura habilita el acceso');
update public.gym_members set created_at = created_at - interval '1 day' where id = :'prepaid';
select is(private.member_access_status(:'prepaid'), 'red', 'un plan posterior a la importación espera su inicio');

select * from finish();
rollback;
