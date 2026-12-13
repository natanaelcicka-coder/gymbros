-- Baja con cuotas pagadas (20261208000001): una cuota desde la fecha de baja con pagos vivos frena la
-- baja; si no, queda abierta para siempre y se lleva los pagos siguientes (auditoría 3, #1).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(14);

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
select throws_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_f', :'today'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'no se da de baja desde hoy si la cuota de +1 ya está paga');
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_f', :'today'::date + 8),
  'la baja después del período pagado sí se puede');
reset role;
select is((select status from public.invoice_balances where membership_id = :'ms_f' and period_start = :'today'::date + 1),
  'paid', 'la cuota pagada queda como estaba (no se anula ni se pierde el pago)');

-- Pago parcial: 100000 paga las tres primeras y 10000 de la de +1.
set local role authenticated;
select public.register_payment(:'gym', :'mp', 100000, 'cash', now(), gen_random_uuid());
select throws_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_p', :'today'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'tampoco si la cuota de +1 tiene un pago parcial');
reset role;
select is((select cancel_effective_date from public.memberships where id = :'ms_p'), null,
  'la baja frenada no deja nada programado');

-- Pago anulado: no cuenta. La baja desde hoy anda y anula la cuota de +1.
set local role authenticated;
select public.register_payment(:'gym', :'mv', 100000, 'cash', now(), gen_random_uuid()) as pay_v \gset
select public.void_payment(:'gym', :'pay_v', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_v', :'today'),
  'con el pago anulado la baja desde hoy sí se puede');
reset role;
select isnt((select voided_at from public.invoices where membership_id = :'ms_v' and period_start = :'today'::date + 1), null,
  'y la cuota de +1, ya sin pagos, queda anulada');

-- Saldo a favor imputado solo (20261209020004): un pago de ayer que sobró y, al dar el alta hoy, el sistema
-- lo imputa a las cuotas de -6 y +1. No es un pago cargado para ese período: la baja anda y la plata vuelve
-- a saldo a favor. (En este archivo todo corre en una transacción: el pago se inserta con fecha de ayer
-- para que la imputación quede posterior al pago, como pasa en la realidad.)
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Saldo a favor', 'manual', 'active')
returning id as ma \gset
insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key, created_at)
select :'gym', :'ma', 60000, g.currency, 'cash', now() - interval '1 day', 'd0000000-0000-4000-8000-000000000341',
       gen_random_uuid(), now() - interval '1 day'
  from public.gyms g where g.id = :'gym';
set local role authenticated;
select public.create_membership(:'gym', :'ma', :'weekly', :'today'::date - 6) as ms_a \gset
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_a', :'today'),
  'la cuota de +1 pagada sola con saldo a favor no frena la baja');
reset role;
select is((select void_reason from public.invoices where membership_id = :'ms_a' and period_start = :'today'::date + 1),
  'Baja del plan', 'esa cuota queda anulada');
select is((select credit from public.member_credits where gym_member_id = :'ma'), 30000::numeric,
  'y lo que tenía imputado vuelve a saldo a favor');
select is((select sum(p.amount) from public.payments p where p.gym_member_id = :'ma'),
  (select sum(b.paid) from public.invoice_balances b where b.gym_member_id = :'ma' and b.status <> 'void')
    + (select credit from public.member_credits where gym_member_id = :'ma'),
  'la cuenta cierra: pagos = pagado en cuotas vigentes + saldo a favor');
select is((select metadata -> 'credit_allocations_released' from public.audit_logs
            where action = 'membership.cancel' and target_id = :'ms_a'), '1'::jsonb,
  'la auditoría dice cuántas imputaciones devolvió, sin montos');

-- Adelantar una baja programada vuelve a avisar (20261209020006): la clave del aviso lleva la fecha.
-- Con email cargado el aviso queda encolado y se puede contar.
insert into public.gym_members (gym_id, display_name, email_encrypted, email_hmac, email_hint, source, status)
values (:'gym', 'Baja adelantada', 'v1:x', repeat('c', 64), 'b•••@mail.com', 'manual', 'active') returning id as mn \gset
set local role authenticated;
select public.create_membership(:'gym', :'mn', :'weekly', :'today'::date) as ms_n \gset
select public.cancel_membership(:'gym', :'ms_n', :'today'::date + 30, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select public.cancel_membership(:'gym', :'ms_n', :'today'::date + 10, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'mn' and template = 'membership_cancelled.v1'), 2,
  'adelantar la baja le vuelve a avisar al socio');
set local role authenticated;
select public.cancel_membership(:'gym', :'ms_n', :'today'::date + 10, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'mn' and template = 'membership_cancelled.v1'), 2,
  'repetir la misma fecha no duplica el aviso');

select * from finish();
rollback;
