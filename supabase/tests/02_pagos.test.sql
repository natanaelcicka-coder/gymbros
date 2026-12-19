-- Test obligatorio 6 de 03 §6 sobre Postgres real: idempotencia, FIFO, anulación, saldo a favor e inmutabilidad.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(14);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000001', 'pagos@tap.test', now(), 'authenticated', 'authenticated'),
       ('d0000000-0000-4000-8000-000000000002', 'pagos-entrenador@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Paula', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Pagos', 'tap-pagos', 'Central') as gym \gset
reset role;

insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 30000, current_date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Moroso', 'manual', 'active')
returning id as member \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'd0000000-0000-4000-8000-000000000002', 'trainer');

set local role authenticated;
-- Alta hace 10 días: salen al menos dos cuotas (más la siguiente si cae en la ventana de emisión).
select public.create_membership(:'gym', :'member', :'plan', current_date - 10);
select ok((select count(*)::int from public.invoices where gym_member_id = :'member') >= 2, 'varias cuotas abiertas');

-- Idempotencia: la misma clave devuelve el mismo pago y no lo duplica.
select public.register_payment(:'gym', :'member', 30000, 'cash', now(), 'e0000000-0000-4000-8000-000000000001') as p1 \gset
select is(public.register_payment(:'gym', :'member', 30000, 'cash', now(), 'e0000000-0000-4000-8000-000000000001'),
          :'p1'::uuid, 'misma clave, mismo pago');
select is((select count(*)::int from public.payments where gym_member_id = :'member'), 1, 'un solo pago');

-- FIFO: el pago cubre la cuota más vieja.
select results_eq(
  format($$ select status from public.invoice_balances where gym_member_id = %L order by period_start $$, :'member'),
  format($$ select unnest(array['paid'] || array_fill('open'::text, array[%s])) $$,
         (select count(*) - 1 from public.invoices where gym_member_id = :'member')),
  'el pago va a la cuota más vieja');

-- Saldo a favor: pagar todo lo que falta más 5000 deja 5000 de crédito.
select (select sum(balance) + 5000 from public.invoice_balances where gym_member_id = :'member') as rest \gset
select public.register_payment(:'gym', :'member', :'rest', 'transfer', now(), gen_random_uuid()) as p2 \gset
select is((select credit::numeric from public.member_credits where gym_member_id = :'member'), 5000::numeric, 'saldo a favor 5000');

-- Anulación: reabre la cuota y no se repite.
select public.void_payment(:'gym', :'p2', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is((select count(*)::int from public.invoice_balances where gym_member_id = :'member' and status = 'paid'), 1,
          'anular reabre las cuotas que había cubierto');
select is((select coalesce(sum(credit), 0)::numeric from public.member_credits where gym_member_id = :'member'), 0::numeric,
          'y se lleva el saldo a favor');
select throws_like(format($$ select public.void_payment(%L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'p2'),
                   '%ALREADY_VOIDED%', 'no se anula dos veces');

-- Ajustes (20261209020005): el monto va con dos decimales; menos de un centavo no llega al check de la tabla.
select (select invoice_id from public.invoice_balances
         where gym_member_id = :'member' and status = 'open' order by period_start limit 1) as open_inv \gset
select throws_ok(format($$ select public.add_invoice_adjustment(%L, %L, 'correction', 0.004, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'open_inv'),
  'P0001', 'INVALID_INPUT', 'un ajuste de menos de un centavo se rechaza con un código propio');
select throws_ok(format($$ select public.add_invoice_adjustment(%L, %L, 'discount', -100.005, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'open_inv'),
  'P0001', 'INVALID_INPUT', 'un ajuste con más de dos decimales no se redondea solo');

-- El entrenador no toca la plata: ni cobra ni anula un pago vivo.
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format($$ select public.register_payment(%L, %L, 30000, 'cash', now(), gen_random_uuid()) $$, :'gym', :'member'),
                 'P0001', 'FORBIDDEN', 'el entrenador no registra cobros');
select throws_ok(format($$ select public.void_payment(%L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'p1'),
                 'P0001', 'FORBIDDEN', 'el entrenador no anula pagos');
reset role;

-- Inmutabilidad: ni postgres cambia un pago o una cuota.
select throws_like(format($$ update public.payments set amount = 1 where id = %L $$, :'p1'), '%IMMUTABLE_ROW%', 'pago inmutable');
select throws_like(format($$ update public.invoices set amount = 1 where gym_member_id = %L $$, :'member'), '%IMMUTABLE_ROW%', 'cuota inmutable');

select * from finish();
rollback;
