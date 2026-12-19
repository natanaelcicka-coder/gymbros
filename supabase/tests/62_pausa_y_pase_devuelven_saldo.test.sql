-- Pausa y pase libre con saldo a favor (20261211000005): como la baja, frenan solo por un pago cargado a mano.
-- Lo que el sistema imputó solo vuelve a saldo a favor y, al reanudar o quitar el pase, la cuota revivida se
-- vuelve a pagar con ese saldo (o queda abierta y se puede anular). En todos los casos la plata cierra.
-- En este archivo todo corre en una transacción: el pago que sobra se inserta con fecha de ayer para que la
-- imputación quede posterior al pago, como pasa en la realidad (igual que 34_baja_con_cuotas_pagadas).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(19);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('f6200000-0000-4000-8000-000000000001', 'pausa-saldo@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6200000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f6200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Pausa Saldo', 'tap-pausa-saldo', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Otro semanal', 'week', 1)
returning id as other \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'weekly', 30000, :'today'::date - 90), (:'gym', :'other', 30000, :'today'::date - 90);

-- Socios con $60.000 pagados ayer, antes del alta: el alta de hace 6 días emite las cuotas de -6 y +1 y el
-- sistema las paga solas con ese saldo.
insert into public.gym_members (gym_id, display_name, source, status) values
  (:'gym', 'Pausa', 'manual', 'active'), (:'gym', 'Sin saldo', 'manual', 'active'), (:'gym', 'Pase', 'manual', 'active');
select id as ma from public.gym_members where gym_id = :'gym' and display_name = 'Pausa' \gset
select id as mc from public.gym_members where gym_id = :'gym' and display_name = 'Sin saldo' \gset
select id as md from public.gym_members where gym_id = :'gym' and display_name = 'Pase' \gset
insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key, created_at)
select :'gym', m.id, 60000, g.currency, 'cash', now() - interval '1 day', 'f6200000-0000-4000-8000-000000000001',
       gen_random_uuid(), now() - interval '1 day'
  from public.gyms g, public.gym_members m where g.id = :'gym' and m.id in (:'ma', :'mc', :'md');
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pagó a mano', 'manual', 'active')
returning id as mb \gset

-- Pagos = pagado en cuotas vigentes + saldo a favor.
create function pg_temp.books_close(p_member uuid) returns boolean language sql as $$
  select (select sum(p.amount) from public.payments p where p.gym_member_id = p_member)
       = coalesce((select sum(b.paid) from public.invoice_balances b where b.gym_member_id = p_member and b.status <> 'void'), 0)
       + coalesce((select c.credit from public.member_credits c where c.gym_member_id = p_member), 0);
$$;

set local role authenticated;
select public.create_membership(:'gym', :'ma', :'weekly', :'today'::date - 6) as ms_a \gset
select public.create_membership(:'gym', :'mc', :'weekly', :'today'::date - 6) as ms_c \gset
select public.create_membership(:'gym', :'md', :'weekly', :'today'::date - 6) as ms_d \gset
select public.create_membership(:'gym', :'mb', :'weekly', :'today'::date - 6) as ms_b \gset
-- Este sí lo cargó la recepción para esas cuotas.
select public.register_payment(:'gym', :'mb', 60000, 'cash', now(), gen_random_uuid());
reset role;
select id as inv_a from public.invoices where membership_id = :'ms_a' and period_start = :'today'::date + 1 \gset
select id as inv_c from public.invoices where membership_id = :'ms_c' and period_start = :'today'::date + 1 \gset
select id as inv_d from public.invoices where membership_id = :'ms_d' and period_start = :'today'::date + 1 \gset

-- 1. Pausar con la cuota de +1 pagada sola: se puede, se anula y la plata vuelve a saldo a favor.
set local role authenticated;
select lives_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_a', :'today'::date + 1, :'today'::date + 8),
  'la cuota pagada sola con saldo a favor no frena la pausa');
reset role;
select is((select void_reason from public.invoices where id = :'inv_a'), 'Pausa del plan', 'esa cuota queda anulada');
select is((select credit from public.member_credits where gym_member_id = :'ma'), 30000::numeric,
  'y lo que tenía imputado vuelve a saldo a favor');
select ok(pg_temp.books_close(:'ma'), 'la plata cierra después de pausar');
select is((select metadata -> 'credit_allocations_released' from public.audit_logs
            where action = 'membership.pause' and target_id = :'ms_a'), '1'::jsonb,
  'la auditoría de la pausa dice cuántas imputaciones devolvió');

-- 2. Reanudar: la cuota revive y se vuelve a pagar con el saldo a favor.
set local role authenticated;
select public.clear_membership_pause(:'gym', :'ms_a');
reset role;
select is((select status from public.invoice_balances where invoice_id = :'inv_a'), 'paid',
  'al reanudar, la cuota revivida queda pagada otra vez con el saldo');
select is((select credit from public.member_credits where gym_member_id = :'ma'), 0::numeric, 'y el saldo a favor se usa');
select ok(pg_temp.books_close(:'ma'), 'la plata cierra después de reanudar');
select is((select count(*)::int from (
            select 1 from public.payment_allocations pa join public.invoices i on i.id = pa.invoice_id
             where i.gym_member_id = :'ma' group by pa.payment_id, pa.invoice_id having sum(pa.amount) < 0) x), 0,
  'ningún pago queda con imputación neta negativa en una cuota');

-- 3. Con un pago cargado a mano para esas cuotas, la pausa y el pase libre siguen frenando.
set local role authenticated;
select throws_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_b', :'today'::date + 1, :'today'::date + 8),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'la pausa frena si la cuota tiene un pago cargado a mano');
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 1)', :'gym', :'ms_b', :'today'::date + 1),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'el pase libre también');

-- 4. La plata devuelta paga otra deuda; al reanudar no queda saldo y la cuota revivida queda abierta, con
--    +30000 y -30000 imputados. Se puede anular: lo imputado neto es cero.
select public.create_membership(:'gym', :'mc', :'other', :'today'::date) as ms_c2 \gset
select public.pause_membership(:'gym', :'ms_c', :'today'::date + 1, :'today'::date + 8);
reset role;
select is((select status from public.invoice_balances where membership_id = :'ms_c2'), 'paid',
  'el saldo devuelto por la pausa paga la otra cuota abierta del socio');
set local role authenticated;
select public.clear_membership_pause(:'gym', :'ms_c');
reset role;
select is((select status from public.invoice_balances where invoice_id = :'inv_c'), 'open',
  'sin saldo, la cuota revivida queda pendiente');
set local role authenticated;
select lives_ok(format('select public.void_invoice(%L, %L, %L)', :'gym', :'inv_c', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'la cuota revivida sin pagar se puede anular aunque tenga imputaciones que se compensan');
reset role;
select ok(pg_temp.books_close(:'mc'), 'la plata cierra después de anularla');

-- 5. Pase libre y quitar el pase: el mismo cierre.
set local role authenticated;
select lives_ok(format('select public.grant_free_pass(%L, %L, %L, 1)', :'gym', :'ms_d', :'today'::date + 1),
  'la cuota pagada sola con saldo a favor no frena el pase libre');
reset role;
select is((select credit from public.member_credits where gym_member_id = :'md'), 30000::numeric,
  'el pase anula la cuota y devuelve la plata a saldo a favor');
set local role authenticated;
select public.end_free_pass(:'gym', :'ms_d');
reset role;
select is((select status from public.invoice_balances where invoice_id = :'inv_d'), 'paid',
  'al quitar el pase, la cuota revivida se vuelve a pagar con el saldo');
select ok(pg_temp.books_close(:'md'), 'la plata cierra después de quitar el pase');

select * from finish();
rollback;
