-- Auditoría 4, B25 (20261209020003): el precio "desde hoy" borra el aumento programado de ese plan.
-- Antes quedaban los dos y las cuotas bajaban de precio al llegar la fecha del aumento viejo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f4600000-0000-4000-8000-000000000001', 'dueno-precio@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4600000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f4600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Precio', 'tap-precio-hoy', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as mensual \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Otro', 'month', 1)
returning id as otro \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as semanal \gset
-- Cada plan con su precio de siempre y un aumento programado. El del semanal cae dentro de la anticipación.
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'mensual', 30000, :'today'::date - 400), (:'gym', :'mensual', 33000, :'today'::date + 20),
  (:'gym', :'otro', 30000, :'today'::date - 400), (:'gym', :'otro', 33000, :'today'::date + 20),
  (:'gym', :'semanal', 10000, :'today'::date - 400), (:'gym', :'semanal', 11000, :'today'::date + 5);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Alta de hoy', 'manual', 'active')
returning id as hoy \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Semanal', 'manual', 'active')
returning id as sem \gset
-- Semanal desde hace 2 días: la cuota de dentro de 5 días ya salió, con el precio programado.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'sem', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_sem \gset
select private.emit_invoices_for_membership(:'ms_sem');

set local role authenticated;
select lives_ok(format('select public.set_plan_price(%L, %L, 35000, %L)', :'gym', :'mensual', :'today'),
  'el dueño cambia el precio desde hoy');
select public.create_membership(:'gym', :'hoy', :'mensual', :'today'::date) as ms_hoy \gset
reset role;

select is((select count(*)::int from public.gym_plan_prices where plan_id = :'mensual' and valid_from > :'today'::date), 0,
  'el aumento programado de ese plan se borra');
select is((select amount from public.invoices where membership_id = :'ms_hoy'), 35000::numeric,
  'la cuota de hoy sale con el precio nuevo');
select is((select amount from public.gym_plan_prices where plan_id = :'mensual' and valid_from <= :'today'::date + 60
            order by valid_from desc limit 1), 35000::numeric,
  'y las de más adelante también: ya no bajan al precio programado viejo');
select is((select count(*)::int from public.gym_plan_prices where plan_id = :'otro' and valid_from > :'today'::date), 1,
  'el aumento programado de otro plan no se toca');
select is((select metadata -> 'scheduled_cancelled' from public.audit_logs
            where action = 'plan.price_set' and gym_id = :'gym' order by id desc limit 1), '1'::jsonb,
  'la auditoría dice cuántos precios programados borró');

-- Un precio programado que ya usa una cuota emitida no se borra (igual que cancel_scheduled_price).
set local role authenticated;
select public.set_plan_price(:'gym', :'semanal', 12000, :'today');
reset role;
select is((select count(*)::int from public.gym_plan_prices where plan_id = :'semanal' and valid_from > :'today'::date), 1,
  'un precio programado con cuotas emitidas queda');

select * from finish();
rollback;
