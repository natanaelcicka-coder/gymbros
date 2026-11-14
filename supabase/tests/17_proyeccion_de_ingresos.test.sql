-- P5 · Proyección de ingresos (20261123000008): el ejemplo del doc, poca historia, igualdad con Reportes,
-- cobros anulados, importación reciente, solo Max, aislamiento y la línea del informe semanal.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(25);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000181', 'proy-dueno-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000182', 'proy-recep-a@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000183', 'proy-dueno-b@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000184', 'proy-dueno-c@tap.test', now(), 'authenticated', 'authenticated');

\set duenoA '{"sub":"d0000000-0000-4000-8000-000000000181","aal":"aal2","role":"authenticated"}'
\set recA   '{"sub":"d0000000-0000-4000-8000-000000000182","aal":"aal2","role":"authenticated"}'
\set duenoB '{"sub":"d0000000-0000-4000-8000-000000000183","aal":"aal2","role":"authenticated"}'
\set duenoC '{"sub":"d0000000-0000-4000-8000-000000000184","aal":"aal2","role":"authenticated"}'
\set uDA d0000000-0000-4000-8000-000000000181

set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Proyección A', 'tap-proyeccion-a', 'Central') as gym_a \gset
select set_config('request.jwt.claims', :'recA', true);
select public.upsert_my_profile('Recepción A', true, 't1', 'p1');
select set_config('request.jwt.claims', :'duenoB', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Proyección B', 'tap-proyeccion-b', 'Central') as gym_b \gset
select set_config('request.jwt.claims', :'duenoC', true);
select public.upsert_my_profile('Dueño C', true, 't1', 'p1');
select public.create_gym('Tap Proyección C', 'tap-proyeccion-c', 'Central') as gym_c \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym_a', 'd0000000-0000-4000-8000-000000000182', 'reception');
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'gym_a', :'gym_b');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym_c';

-- A: un socio con una membresía cargada directo, sin la RPC: create_membership emite la cuota de hoy,
-- que entre febrero y mayo de 2027 caería en los meses medidos y cambiaría el emitido y las tasas.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym_a', 'Mensual', 'month', 1);
select id as plan_a from public.gym_plans where gym_id = :'gym_a' \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym_a', :'plan_a', 20000, current_date - 30);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym_a', 'Socio A', 'manual', 'active');
select id as soc_a from public.gym_members where gym_id = :'gym_a' \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym_a', :'soc_a', :'plan_a', '2027-01-01', '2027-01-01');
select id as ms_a from public.memberships where gym_id = :'gym_a' \gset
select id as price_a from public.gym_plan_prices where gym_id = :'gym_a' \gset

-- El ejemplo del doc: $2.000.000 emitidos cada mes. Feb, mar y abr: al día 15 se había cobrado $1.000.000
-- (quedaba $1.000.000) y después $400.000, $500.000 y $600.000. Mayo: cobrado al 15, $1.200.000.
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date,
                             amount, currency, plan_price_id)
select :'gym_a', :'soc_a', :'ms_a', 100 + n, s, (s + interval '1 month')::date, s + 10, 2000000, 'ARS', :'price_a'
  from generate_series(1, 4) n, lateral (select make_date(2027, n + 1, 1) as s) d;
insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key) values
  (:'gym_a', :'soc_a', 1000000, 'ARS', 'cash', '2027-02-10 15:00-03', :'uDA', gen_random_uuid()),
  (:'gym_a', :'soc_a',  400000, 'ARS', 'cash', '2027-02-20 15:00-03', :'uDA', gen_random_uuid()),
  -- Borde del corte, en hora del gimnasio: el 15 a las 23:00 cuenta antes; el 16 a las 00:30, después.
  (:'gym_a', :'soc_a', 1000000, 'ARS', 'cash', '2027-03-15 23:00-03', :'uDA', gen_random_uuid()),
  (:'gym_a', :'soc_a',  500000, 'ARS', 'cash', '2027-03-16 00:30-03', :'uDA', gen_random_uuid()),
  (:'gym_a', :'soc_a', 1000000, 'ARS', 'cash', '2027-04-05 15:00-03', :'uDA', gen_random_uuid()),
  (:'gym_a', :'soc_a',  600000, 'ARS', 'cash', '2027-04-25 15:00-03', :'uDA', gen_random_uuid()),
  (:'gym_a', :'soc_a', 1200000, 'ARS', 'cash', '2027-05-10 15:00-03', :'uDA', gen_random_uuid());

select private.revenue_projection_core(:'gym_a', '2027-05-15') as p \gset
select is(:'p'::jsonb ->> 'invoiced', '2000000.00', 'mayo: emitido');
select is(:'p'::jsonb ->> 'collected', '1200000.00', 'mayo: cobrado hasta el 15');
select is(:'p'::jsonb ->> 'pending', '800000.00', 'mayo: pendiente = emitido - cobrado');
select is(:'p'::jsonb -> 'rates_percent', '[40, 50, 60]'::jsonb, 'tasas de feb, mar y abr, de la más vieja a la más nueva');
select is((:'p'::jsonb ->> 'history_months')::int, 3, '3 meses cerrados con cuotas');
select is(:'p'::jsonb ->> 'min', '1520000.00', 'mínimo del ejemplo del doc');
select is(:'p'::jsonb ->> 'max', '1680000.00', 'máximo del ejemplo del doc');
select is(:'p'::jsonb ->> 'month_start', '2027-05-01', 'month_start');
select is((:'p'::jsonb ->> 'imported_recently')::boolean, false, 'sin importaciones recientes');

-- Igualdad con Reportes: el emitido del mes es el de report_summary (dueño) y el de private.gym_report.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select public.report_summary(:'gym_a', '2027-05-01', '2027-05-31') ->> 'invoiced' as rs_inv \gset
reset role;
select is(:'p'::jsonb ->> 'invoiced', :'rs_inv', 'emitido = report_summary del mes');
select is(:'p'::jsonb ->> 'collected', private.gym_report(:'gym_a', '2027-05-01', '2027-05-15') ->> 'collected',
  'cobrado = private.gym_report del 1 al 15');

-- Poca historia: abril visto desde el 15 mira ene (sin cuotas), feb y mar.
select private.revenue_projection_core(:'gym_a', '2027-04-15') as p2 \gset
select is((:'p2'::jsonb ->> 'history_months')::int, 2, 'sin cuotas en enero: 2 meses de historia');
select ok(:'p2'::jsonb -> 'min' = 'null'::jsonb and :'p2'::jsonb -> 'max' = 'null'::jsonb, 'con menos de 3 meses no hay rango');
select is(:'p2'::jsonb -> 'rates_percent', '[40, 50]'::jsonb, 'trae solo las tasas de los meses con cuotas');
select ok(:'p2'::jsonb ->> 'invoiced' = '2000000.00' and :'p2'::jsonb ->> 'collected' = '1000000.00'
          and :'p2'::jsonb ->> 'pending' = '1000000.00', 'sin rango igual vienen emitido, cobrado y pendiente');

-- Cobros anulados: no cuentan.
insert into public.payments (id, gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key)
values ('e0000000-0000-4000-8000-000000000181', :'gym_a', :'soc_a', 300000, 'ARS', 'cash', '2027-05-11 15:00-03', :'uDA', gen_random_uuid());
insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
values ('e0000000-0000-4000-8000-000000000181', :'gym_a', 'cargado por error', :'uDA');
select is(private.revenue_projection_core(:'gym_a', '2027-05-15') ->> 'collected', '1200000.00', 'un cobro anulado no cuenta');

-- Importación reciente: avisa si hubo una en los últimos 4 meses.
insert into public.member_imports (gym_id, created_by, created_at) values (:'gym_a', :'uDA', '2027-03-01 12:00-03');
select is((private.revenue_projection_core(:'gym_a', '2027-05-15') ->> 'imported_recently')::boolean, true,
  'importación de hace 2 meses: imported_recently');

-- La RPC: solo el dueño, solo con la función, sin cruzar gimnasios.
set local role authenticated;
select set_config('request.jwt.claims', :'duenoA', true);
select ok(public.revenue_projection(:'gym_a') ? 'pending', 'el dueño de un Max la lee');
select set_config('request.jwt.claims', :'recA', true);
select throws_ok(format('select public.revenue_projection(%L)', :'gym_a'), 'P0001', 'FORBIDDEN', 'la recepción no la ve');
select set_config('request.jwt.claims', :'duenoB', true);
select throws_ok(format('select public.revenue_projection(%L)', :'gym_a'), 'P0001', 'FORBIDDEN', 'el dueño de B no ve la de A');
select set_config('request.jwt.claims', :'duenoC', true);
select throws_ok(format('select public.revenue_projection(%L)', :'gym_c'), 'P0001', 'FEATURE_NOT_IN_PLAN',
  'Estándar no tiene la proyección');
reset role;

-- Informe semanal: un Max la lleva en el payload; el mensual, no.
select is(private.owner_report_for(:'gym_a', '2027-05-17'), 1, 'sale el informe semanal (lunes)');
select is((select d.payload -> 'projection' ->> 'today' from public.notification_deliveries d
            where d.gym_id = :'gym_a' and d.template = 'owner_report.v1' and d.payload ->> 'frequency' = 'weekly'),
  '2027-05-17', 'el informe semanal de un Max trae la proyección del día');
insert into public.owner_report_settings (gym_id, frequency) values (:'gym_a', 'monthly');
select is(private.owner_report_for(:'gym_a', '2027-06-01'), 1, 'sale el informe mensual (día 1)');
select ok((select not (d.payload ? 'projection') from public.notification_deliveries d
            where d.gym_id = :'gym_a' and d.template = 'owner_report.v1' and d.payload ->> 'frequency' = 'monthly'),
  'el mensual no la lleva');

select * from finish();
rollback;
