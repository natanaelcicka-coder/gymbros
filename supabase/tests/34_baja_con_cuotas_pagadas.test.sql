-- Baja con cuotas pagadas (20261208000001): una cuota desde la fecha de baja con pagos vivos frena la
-- baja; si no, queda abierta para siempre y se lleva los pagos siguientes (auditoría 3, #1).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000341', 'baja-pagada@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000341","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000341","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Baja Pagada', 'tap-baja-pagada', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'weekly', 30000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pago completo', 'manual', 'active')
returning id as mf \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pago parcial', 'manual', 'active')
returning id as mp \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pago anulado', 'manual', 'active')
returning id as mv \gset

-- Los tres: alta semanal hace 20 días (7 días de anticipo): cuotas de -20, -13, -6 y +1.
set local role authenticated;
select public.create_membership(:'gym', :'mf', :'weekly', :'today'::date - 20) as ms_f \gset
select public.create_membership(:'gym', :'mp', :'weekly', :'today'::date - 20) as ms_p \gset
select public.create_membership(:'gym', :'mv', :'weekly', :'today'::date - 20) as ms_v \gset

-- Pago completo: 120000 paga las cuatro, también la de +1.
select public.register_payment(:'gym', :'mf', 120000, 'cash', now(), gen_random_uuid());
select throws_ok(format($$ select public.cancel_membership(%L, %L, %L, 'Se muda de barrio') $$, :'gym', :'ms_f', :'today'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'no se da de baja desde hoy si la cuota de +1 ya está paga');
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'Se muda de barrio') $$, :'gym', :'ms_f', :'today'::date + 8),
  'la baja después del período pagado sí se puede');
reset role;
select is((select status from public.invoice_balances where membership_id = :'ms_f' and period_start = :'today'::date + 1),
  'paid', 'la cuota pagada queda como estaba (no se anula ni se pierde el pago)');

-- Pago parcial: 100000 paga las tres primeras y 10000 de la de +1.
set local role authenticated;
select public.register_payment(:'gym', :'mp', 100000, 'cash', now(), gen_random_uuid());
select throws_ok(format($$ select public.cancel_membership(%L, %L, %L, 'Se muda de barrio') $$, :'gym', :'ms_p', :'today'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'tampoco si la cuota de +1 tiene un pago parcial');
reset role;
select is((select cancel_effective_date from public.memberships where id = :'ms_p'), null,
  'la baja frenada no deja nada programado');

-- Pago anulado: no cuenta. La baja desde hoy anda y anula la cuota de +1.
set local role authenticated;
select public.register_payment(:'gym', :'mv', 100000, 'cash', now(), gen_random_uuid()) as pay_v \gset
select public.void_payment(:'gym', :'pay_v', 'cargado por error');
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'Se muda de barrio') $$, :'gym', :'ms_v', :'today'),
  'con el pago anulado la baja desde hoy sí se puede');
reset role;
select isnt((select voided_at from public.invoices where membership_id = :'ms_v' and period_start = :'today'::date + 1), null,
  'y la cuota de +1, ya sin pagos, queda anulada');

select * from finish();
rollback;
