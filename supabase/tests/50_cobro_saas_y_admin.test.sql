-- Auditoría 4, grupo 4 (20261209040001 en adelante): lo que GymBrOS le cobra a cada gimnasio y la Admin en la base.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f5000000-0000-4000-8000-000000000001', 'g4-uno@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000008', 'g4-finanzas@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000009', 'g4-super@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('f5000000-0000-4000-8000-000000000008', 'finance'),
  ('f5000000-0000-4000-8000-000000000009', 'superadmin');

\set o1  '{"sub":"f5000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'
\set fin '{"sub":"f5000000-0000-4000-8000-000000000008","aal":"aal2","role":"authenticated"}'
\set sup '{"sub":"f5000000-0000-4000-8000-000000000009","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'o1', true);
select public.upsert_my_profile('Dueña Uno', true, 't1', 'p1');
select public.create_gym('Tap G4 Uno', 'tap-g4-uno', 'Central') as g1 \gset
reset role;
select private.gym_today(:'g1') as today \gset

-- B13. El precio especial es del plan para el que se negoció: con el mismo plan queda, con otro se borra.
update public.gym_saas_subscriptions set plan_code = 'plus', price_override = 30000 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'g1', 'plus', 'mismo plan, sin cambio') ->> 'price_override_cleared', 'false',
  'confirmar el mismo plan no avisa nada');
reset role;
select is((select price_override from public.gym_saas_subscriptions where gym_id = :'g1'), 30000::numeric(12,2),
  'y el precio especial queda');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'g1', 'estandar', 'baja de plan acordada') ->> 'price_override_cleared', 'true',
  'cambiar a otro plan avisa que se quitó el precio especial');
reset role;
select is((select price_override from public.gym_saas_subscriptions where gym_id = :'g1'), null::numeric(12,2),
  'el precio especial del plan anterior se borra');
select is((select (metadata ->> 'price_override_cleared')::numeric from public.audit_logs
            where action = 'admin.gym_plan' and gym_id = :'g1' order by id desc limit 1), 30000::numeric,
  'el precio que se borró queda en la auditoría');
-- En prueba: confirmar el plan de la prueba la termina y conserva el precio; pasar a otro lo borra.
update public.gym_saas_subscriptions set status = 'trialing', trial_ends_on = :'today'::date + 5, price_override = 20000
 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_change_gym_plan(:'g1', 'estandar', 'termina la prueba en su plan');
reset role;
select is((select status || ':' || price_override from public.gym_saas_subscriptions where gym_id = :'g1'), 'active:20000.00',
  'terminar la prueba en el mismo plan conserva el precio especial');
update public.gym_saas_subscriptions set status = 'trialing', trial_ends_on = :'today'::date + 5 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_change_gym_plan(:'g1', 'plus', 'termina la prueba en otro plan');
reset role;
select is((select status || ':' || coalesce(price_override::text, 'sin precio') from public.gym_saas_subscriptions where gym_id = :'g1'),
  'active:sin precio', 'terminar la prueba en otro plan lo borra');

select * from finish();
rollback;
