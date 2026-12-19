-- Auditoría 4, grupo 4 (20261209040001 en adelante): lo que GymBrOS le cobra a cada gimnasio y la Admin en la base.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(42);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f5000000-0000-4000-8000-000000000001', 'g4-uno@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000002', 'g4-dos@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000003', 'g4-tres@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000008', 'g4-finanzas@tap.test', now(), 'authenticated', 'authenticated'),
  ('f5000000-0000-4000-8000-000000000009', 'g4-super@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('f5000000-0000-4000-8000-000000000008', 'finance'),
  ('f5000000-0000-4000-8000-000000000009', 'superadmin');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set o1  '{"sub":"f5000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set o2  '{"sub":"f5000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set o3  '{"sub":"f5000000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set fin '{"sub":"f5000000-0000-4000-8000-000000000008","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sup '{"sub":"f5000000-0000-4000-8000-000000000009","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

set local role authenticated;
select set_config('request.jwt.claims', :'o1', true);
select public.upsert_my_profile('Dueña Uno', true, 't1', 'p1');
select public.create_gym('Tap G4 Uno', 'tap-g4-uno', 'Central') as g1 \gset
select set_config('request.jwt.claims', :'o2', true);
select public.upsert_my_profile('Dueño Dos', true, 't1', 'p1');
select public.create_gym('Tap G4 Dos', 'tap-g4-dos', 'Central') as g2 \gset
select set_config('request.jwt.claims', :'o3', true);
select public.upsert_my_profile('Dueña Tres', true, 't1', 'p1');
select public.create_gym('Tap G4 Tres', 'tap-g4-tres', 'Central') as g3 \gset
reset role;
select private.gym_today(:'g1') as today \gset

-- B13. El precio especial es del plan para el que se negoció: con el mismo plan queda, con otro se borra.
update public.gym_saas_subscriptions set plan_code = 'plus', price_override = 30000 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'g1', 'plus', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') ->> 'price_override_cleared', 'false',
  'confirmar el mismo plan no avisa nada');
reset role;
select is((select price_override from public.gym_saas_subscriptions where gym_id = :'g1'), 30000::numeric(12,2),
  'y el precio especial queda');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'g1', 'estandar', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') ->> 'price_override_cleared', 'true',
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
select public.admin_change_gym_plan(:'g1', 'estandar', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select status || ':' || price_override from public.gym_saas_subscriptions where gym_id = :'g1'), 'active:20000.00',
  'terminar la prueba en el mismo plan conserva el precio especial');
update public.gym_saas_subscriptions set status = 'trialing', trial_ends_on = :'today'::date + 5 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_change_gym_plan(:'g1', 'plus', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select status || ':' || coalesce(price_override::text, 'sin precio') from public.gym_saas_subscriptions where gym_id = :'g1'),
  'active:sin precio', 'terminar la prueba en otro plan lo borra');

-- B12. La factura sin monto no cruza un cambio del precio de lista ni del precio especial.
update public.gym_saas_subscriptions set plan_code = 'estandar', current_period_start = :'today'::date - 60 where gym_id = :'g2';
select monthly_price as p_estandar from public.saas_plans where code = 'estandar' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_update_saas_plan('estandar', 100, 5, 1, 10, :'p_estandar'::numeric, 'mismo precio, sin cambio');
reset role;
select is((select price_since from public.saas_plans where code = 'estandar'), null::date,
  'guardar el plan con el mismo precio no anota fecha');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_update_saas_plan('estandar', 100, 5, 1, 10, :'p_estandar'::numeric + 1000, 'aumento del mes');
reset role;
select is((select price_since from public.saas_plans where code = 'estandar'), :'today'::date,
  'cambiar el precio de lista anota que rige desde hoy');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g2', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'el mes que ya corría no sale solo con el precio nuevo');
select (public.admin_issue_saas_invoice(:'g2', :'today', :'today'::date + 30, :'today'::date + 10)) ->> 'invoice_id' as inv_new \gset
select (public.admin_issue_saas_invoice(:'g2', :'today'::date - 30, :'today'::date - 1, :'today'::date + 5, :'p_estandar')) ->> 'invoice_id' as inv_hand \gset
reset role;
select is((select amount from public.saas_invoices where id = :'inv_new'), :'p_estandar'::numeric(12,2) + 1000,
  'el período que empieza hoy sale solo y con el precio nuevo');
select is((select amount from public.saas_invoices where id = :'inv_hand'), :'p_estandar'::numeric(12,2),
  'con el monto escrito a mano, el mes pasado sale con el precio viejo');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_set_price_override(:'g2', 40000, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select current_period_start from public.gym_saas_subscriptions where gym_id = :'g2'), :'today'::date,
  'cambiar el precio especial arranca el período hoy');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g2', :'today'::date - 60, :'today'::date - 31, :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'un período anterior al precio especial no sale solo con ese precio');
reset role;
update public.gym_saas_subscriptions set current_period_start = :'today'::date - 60 where gym_id = :'g2';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_set_price_override(:'g2', 40000, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select (public.admin_issue_saas_invoice(:'g2', :'today'::date - 60, :'today'::date - 31, :'today'::date + 5)) ->> 'invoice_id' as inv_esp \gset
reset role;
select is((select current_period_start from public.gym_saas_subscriptions where gym_id = :'g2'), :'today'::date - 60,
  'guardar el mismo precio especial no arranca el período');
select is((select amount from public.saas_invoices where id = :'inv_esp'), 40000::numeric(12,2),
  'con precio especial vigente, el cambio del precio de lista no frena la factura');

-- Hallazgo del 21/11. Con deuda, reelegir el mismo plan no arranca el período (frenaba la factura sin monto del mes).
update public.gym_saas_subscriptions set status = 'past_due', current_period_start = :'today'::date - 20 where gym_id = :'g1';
set local role authenticated;
select set_config('request.jwt.claims', :'o1', true);
select is(public.choose_saas_plan(:'g1', 'plus') ->> 'status', 'past_due', 'con deuda reelige su mismo plan y la deuda sigue');
reset role;
select is((select current_period_start from public.gym_saas_subscriptions where gym_id = :'g1'), :'today'::date - 20,
  'reelegir el mismo plan no arranca el período');
set local role authenticated;
select set_config('request.jwt.claims', :'o1', true);
select public.choose_saas_plan(:'g1', 'max');
reset role;
select is((select plan_code || ':' || current_period_start from public.gym_saas_subscriptions where gym_id = :'g1'),
  'max:' || :'today', 'cambiar de plan sí lo arranca');

-- Menor. El vencimiento va de 31 días antes del período a 60 después (un año mal escrito no entra).
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000)', :'g2', :'today'::date + 100, :'today'::date + 130, :'today'::date + 130 + 367),
  'P0001', 'INVALID_INPUT', 'un vencimiento más de un año después del período no entra');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000)', :'g2', :'today'::date + 100, :'today'::date + 130, :'today'::date + 100 - 367),
  'P0001', 'INVALID_INPUT', 'ni uno de más de un año antes');
-- Ronda 2: el año corrido en uno (2025 o 2027 para diciembre de 2026) entraba en ±366 días.
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000)', :'g2', '2026-12-01', '2026-12-31', '2025-12-10'),
  'P0001', 'INVALID_INPUT', 'un vencimiento con el año de antes no entra');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000)', :'g2', '2026-12-01', '2026-12-31', '2027-12-10'),
  'P0001', 'INVALID_INPUT', 'ni uno con el año de después');
reset role;

-- B14. Una factura con pagos no se anula (los pagos no se borran); una sin pagos, sí.
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select public.admin_register_saas_payment(:'inv_new', 1000, 'transfer', now(), null, gen_random_uuid());
select throws_ok(format('select public.admin_void_saas_invoice(%L, %L)', :'inv_new', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'una factura con un pago parcial no se anula');
select lives_ok(format('select public.admin_void_saas_invoice(%L, %L)', :'inv_hand', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'una factura sin pagos se anula');
reset role;
select is((select string_agg(status, ',' order by status) from public.saas_invoice_balances where invoice_id in (:'inv_new', :'inv_hand')),
  'partial,void', 'la que tiene pagos sigue vigente y la otra queda anulada');

-- Menor. Cerrar un gimnasio saltea los avisos que tenía en cola; el aviso del cierre a los dueños sale igual.
insert into public.notification_deliveries (gym_id, user_id, channel, template, dedupe_key)
values (:'g3', 'f5000000-0000-4000-8000-000000000003', 'email', 'test.v1', 'g4:en-cola'),
       (:'g3', 'f5000000-0000-4000-8000-000000000003', 'email', 'support_access.v1', 'g4:soporte');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_set_gym_status(:'g3', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
select is((select status from public.notification_deliveries where dedupe_key = 'g4:en-cola'), 'skipped',
  'cerrar saltea los avisos que el gimnasio tenía en cola');
select is((select status from public.notification_deliveries where dedupe_key = 'g4:soporte'), 'pending',
  'pero no el aviso al dueño de que soporte entró a sus datos');
select is((select string_agg(distinct status, ',') from public.notification_deliveries
            where gym_id = :'g3' and template = 'gym_status_changed.v1'), 'pending',
  'y el aviso del cierre a los dueños queda para enviar');

-- Hallazgo del 21/11. Cerrado libera el lugar Gratis; reabrirlo no puede dejar al dueño con dos gimnasios Gratis.
set local role authenticated;
select set_config('request.jwt.claims', :'o3', true);
select public.create_gym('Tap G4 Tres B', 'tap-g4-tres-b', 'Central');
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.admin_set_gym_status(%L, %L, %L)', :'g3', 'active', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'FREE_PLAN_ALREADY_USED', 'un cerrado en Gratis no se reabre si el dueño ya abrió otro Gratis');
select throws_ok(format('select public.admin_set_gym_status(%L, %L, %L)', :'g3', 'suspended', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'FREE_PLAN_ALREADY_USED', 'tampoco pasándolo a suspendido');
reset role;
update public.gym_saas_subscriptions set plan_code = 'plus' where gym_id = :'g3';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.admin_set_gym_status(%L, null, %L)', :'g3', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'INVALID_INPUT', 'un estado vacío da INVALID_INPUT y no un error crudo de la base');
select lives_ok(format('select public.admin_set_gym_status(%L, %L, %L)', :'g3', 'active', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'con un plan pago se reabre igual');
reset role;

-- B16. Nada pone la suscripción en past_due: la lista de gimnasios lo calcula con las facturas vencidas sin pagar.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is((select l.saas_status from public.admin_list_gyms('tap-g4-dos', 50, 0) l where l.gym_id = :'g2'), 'active',
  'con facturas abiertas que todavía no vencieron sigue en "Pagando"');
select set_config('request.jwt.claims', :'fin', true);
select (public.admin_issue_saas_invoice(:'g2', :'today'::date - 120, :'today'::date - 91, :'today'::date - 80, 1000)) ->> 'invoice_id' as inv_old \gset
select is((select l.saas_status from public.admin_list_gyms('tap-g4-dos', 50, 0) l where l.gym_id = :'g2'), 'past_due',
  'con una factura vencida sin pagar pasa a "con deuda"');
select public.admin_register_saas_payment(:'inv_old', 1000, 'transfer', now(), null, gen_random_uuid());
select is((select l.saas_status from public.admin_list_gyms('tap-g4-dos', 50, 0) l where l.gym_id = :'g2'), 'active',
  'al pagarla vuelve a "Pagando"');
reset role;

-- Menor. Un segundo código de descuento pisa las fechas del primero: la factura atrasada de un período que tenía el
-- primero no sale sola a precio de lista. g2 paga 40000 de precio especial y tuvo 10 % hasta hace dos meses.
update public.gym_saas_subscriptions
   set current_period_start = :'today'::date - 200, discount_percent = 10,
       discount_from = :'today'::date - 150, discount_until = :'today'::date - 61
 where gym_id = :'g2';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_create_promo_code('G4-20OFF', 'percent_off', null, null, 20, 3, null, null, null);
select set_config('request.jwt.claims', :'o2', true);
select is(public.redeem_promo_code(:'g2', 'G4-20OFF') ->> 'discount_percent', '20', 'canjea un segundo código de descuento');
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'g2', :'today'::date - 150, :'today'::date - 125, :'today'::date - 120),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'un período del descuento anterior no sale solo: el monto va a mano');
select (public.admin_issue_saas_invoice(:'g2', :'today'::date + 31, :'today'::date + 60, :'today'::date + 40)) ->> 'invoice_id' as inv_disc \gset
reset role;
select is((select amount from public.saas_invoices where id = :'inv_disc'), 32000::numeric(12,2),
  'un período dentro del descuento vigente sale solo con su 20 % menos');

-- Menor. "Gimnasios por plan" no cuenta los cerrados (g3 quedó activo en Plus).
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select coalesce((public.admin_overview() -> 'gyms_by_plan' ->> 'plus')::int, 0) as plus0 \gset
select public.admin_set_gym_status(:'g3', 'closed', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select is(coalesce((public.admin_overview() -> 'gyms_by_plan' ->> 'plus')::int, 0), :'plus0'::int - 1,
  'un gimnasio cerrado deja de contarse en su plan');
reset role;

-- Menor. La tarea diaria termina la prueba vencida y limpia su fecha; el aviso sale una sola vez.
update public.gym_saas_subscriptions set plan_code = 'max', status = 'trialing', trial_ends_on = :'today'::date - 1
 where gym_id = :'g1';
select private.job_saas_lifecycle();
select private.job_saas_lifecycle();
select is((select plan_code || ':' || status || ':' || coalesce(trial_ends_on::text, 'sin fecha')
             from public.gym_saas_subscriptions where gym_id = :'g1'), 'free:active:sin fecha',
  'la prueba vencida pasa a Gratis y no queda la fecha de la prueba');
select is((select count(*)::int from public.notifications where gym_id = :'g1' and template = 'trial_ended.v1'), 1,
  'el fin de la prueba se avisa una sola vez');

select * from finish();
rollback;
