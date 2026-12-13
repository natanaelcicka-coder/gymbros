-- Fase 2 (20261122000001): códigos de promoción, "Elegí tu plan", fin de la prueba y solo lectura por exceso.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(83);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000081', 'promo-dueno@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000082', 'promo-finanzas@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000083', 'promo-soporte@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000084', 'promo-super@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000085', 'promo-otro@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('d0000000-0000-4000-8000-000000000082', 'finance'),
  ('d0000000-0000-4000-8000-000000000083', 'support'),
  ('d0000000-0000-4000-8000-000000000084', 'superadmin');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set owner '{"sub":"d0000000-0000-4000-8000-000000000081","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set fin   '{"sub":"d0000000-0000-4000-8000-000000000082","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sop   '{"sub":"d0000000-0000-4000-8000-000000000083","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sup   '{"sub":"d0000000-0000-4000-8000-000000000084","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set other '{"sub":"d0000000-0000-4000-8000-000000000085","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select public.create_gym('Tap Promos', 'tap-promos', 'Central') as gym \gset
select set_config('request.jwt.claims', :'other', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
select public.create_gym('Tap Promos Otro', 'tap-promos-otro', 'Central') as gym2 \gset
reset role;
select private.gym_today(:'gym') as today \gset

-- Las nuevas no las ejecuta anon.
select ok(not has_function_privilege('anon', 'public.check_promo_code(text)', 'EXECUTE'), 'anon no ejecuta check_promo_code');
select ok(not has_function_privilege('anon', 'public.redeem_promo_code(uuid, text)', 'EXECUTE'), 'anon no ejecuta redeem_promo_code');
select ok(not has_function_privilege('anon', 'public.choose_saas_plan(uuid, text)', 'EXECUTE'), 'anon no ejecuta choose_saas_plan');
select ok(not has_function_privilege('anon', 'public.admin_signup_funnel(integer)', 'EXECUTE'), 'anon no ejecuta admin_signup_funnel');
select ok(not has_function_privilege('authenticated', 'private.job_saas_lifecycle()', 'EXECUTE'), 'un usuario no ejecuta la tarea diaria');

-- Alta de códigos: superadmin y finanzas sí; soporte no.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_create_promo_code(' tap-max30 ', 'free_days', 'max', 30, 50, 6, null, 1, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') ->> 'id' as max30 \gset
select set_config('request.jwt.claims', :'fin', true);
select lives_ok($$ select public.admin_create_promo_code('TAP-20OFF', 'percent_off', null, null, 20, 3, null, null, null) $$,
  'finanzas crea un código de descuento');
select lives_ok($$ select public.admin_create_promo_code('TAP-10OFF', 'percent_off', null, null, 10, 1, null, null, null) $$,
  'finanzas crea otro código de descuento');
select lives_ok($$ select public.admin_create_promo_code('TAP-PLUS15', 'free_days', 'plus', 15, null, null, null, null, null) $$,
  'finanzas crea un código de días gratis');
select public.admin_create_promo_code('TAP-PAUSA', 'free_days', 'plus', 15, null, null, null, null, null) ->> 'id' as pausa \gset
select throws_ok($$ select public.admin_create_promo_code('TAP-MAX30', 'free_days', 'max', 30, null, null, null, null, null) $$,
  'P0001', 'ALREADY_EXISTS', 'un código repetido (sin importar mayúsculas) no se crea');
select throws_ok($$ select public.admin_create_promo_code('A!', 'free_days', 'max', 30, null, null, null, null, null) $$,
  'P0001', 'INVALID_INPUT', 'el código tiene formato');
select throws_ok($$ select public.admin_create_promo_code('TAP-FREE', 'free_days', 'free', 30, null, null, null, null, null) $$,
  'P0001', 'INVALID_INPUT', 'no hay días gratis del plan Gratis');
select throws_ok($$ select public.admin_create_promo_code('TAP-CERO', 'percent_off', null, null, 0, 3, null, null, null) $$,
  'P0001', 'INVALID_INPUT', 'el descuento va de 1 a 100');
select throws_ok($$ select public.admin_create_promo_code('TAP-AYER', 'percent_off', null, null, 10, 3, current_date - 2, null, null) $$,
  'P0001', 'INVALID_INPUT', 'no se crea un código ya vencido');
select set_config('request.jwt.claims', :'sop', true);
select throws_ok($$ select public.admin_create_promo_code('TAP-SOPORTE', 'percent_off', null, null, 10, 3, null, null, null) $$,
  'P0001', 'FORBIDDEN', 'soporte no crea códigos');
select throws_ok($$ select public.admin_set_promo_code_active(gen_random_uuid(), false) $$,
  'P0001', 'FORBIDDEN', 'soporte no pausa códigos');
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_set_promo_code_active(:'pausa', false) ->> 'active', 'false', 'finanzas pausa un código');
reset role;

select is((select code || ':' || kind || ':' || plan_code || ':' || free_days || ':' || coalesce(percent_off::text, '-')
             from public.promo_codes where id = :'max30'),
          'TAP-MAX30:free_days:max:30:-', 'normaliza el código y descarta los campos del otro tipo');
-- Un código vencido solo se puede dar como dato viejo: se carga directo.
insert into public.promo_codes (code, kind, percent_off, discount_months, expires_on, created_by)
values ('TAP-VIEJO', 'percent_off', 10, 1, :'today'::date - 1, 'd0000000-0000-4000-8000-000000000084');

-- check_promo_code
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.check_promo_code(' tap-max30 ') - 'expires_on',
          '{"valid": true, "reason": null, "kind": "free_days", "plan_code": "max", "plan_name": "Max",
            "free_days": 30, "percent_off": null, "discount_months": null}'::jsonb,
          'check devuelve qué da un código válido');
select is(public.check_promo_code('NO-EXISTE')->>'reason', 'not_found', 'un código inexistente es not_found');
select is(public.check_promo_code('TAP-PAUSA')->>'reason', 'not_found', 'un código pausado responde como inexistente');
select is(public.check_promo_code('TAP-VIEJO')->>'reason', 'expired', 'un código vencido es expired');

-- redeem_promo_code: errores
select set_config('request.jwt.claims', :'other', true);
select throws_ok(format('select public.redeem_promo_code(%L, ''TAP-MAX30'')', :'gym'), 'P0001', 'FORBIDDEN',
  'un usuario de otro gimnasio no canjea en el tuyo');
select set_config('request.jwt.claims', :'owner', true);
select is(public.redeem_promo_code(:'gym', 'NO-EXISTE') ->> 'error', 'PROMO_INVALID', 'código inexistente');
select is(public.redeem_promo_code(:'gym', 'TAP-PAUSA') ->> 'error', 'PROMO_INVALID', 'código pausado');
select is(public.redeem_promo_code(:'gym', 'TAP-VIEJO') ->> 'error', 'PROMO_EXPIRED', 'código vencido');

-- free_days: el gimnasio pasa a prueba del plan del código.
select is(public.redeem_promo_code(:'gym', 'tap-max30'),
          jsonb_build_object('kind', 'free_days', 'plan_code', 'max', 'trial_ends_on', :'today'::date + 30,
                             'discount_percent', null, 'discount_until', null),
          'canjea 30 días del plan Max');
select is((public.my_gym_access(:'gym') ->> 'subscription_status'), 'trialing', 'queda en prueba');
select is(public.redeem_promo_code(:'gym', 'TAP-MAX30') ->> 'error', 'PROMO_ALREADY_USED',
  'el mismo gimnasio no lo usa dos veces');
select is(public.redeem_promo_code(:'gym', 'TAP-PLUS15') ->> 'error', 'PROMO_ALREADY_ACTIVE',
  'en prueba no se canjea otra prueba');
-- Los intentos fallidos cuentan para el tope de 10/h (si fueran excepción, se revertiría la suma).
reset role;
select is((select hits from public.rate_limits where bucket = 'promo_redeem:d0000000-0000-4000-8000-000000000081'), 6,
  'cada canje, fallido o no, suma al tope');
set local role authenticated;
select set_config('request.jwt.claims', :'other', true);
select is(public.redeem_promo_code(:'gym2', 'TAP-MAX30') ->> 'error', 'PROMO_EXHAUSTED',
  'con el cupo lleno, otro gimnasio no lo usa');
select is(public.check_promo_code('TAP-MAX30')->>'reason', 'exhausted', 'check avisa el cupo lleno');
reset role;
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym2';
set local role authenticated;
select set_config('request.jwt.claims', :'other', true);
select is(public.redeem_promo_code(:'gym2', 'TAP-PLUS15') ->> 'error', 'PROMO_NOT_APPLICABLE',
  'en un plan pago no se canjean días gratis');
reset role;
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gym2';

-- percent_off
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.redeem_promo_code(:'gym', 'TAP-20OFF') - 'trial_ends_on' - 'plan_code',
          jsonb_build_object('kind', 'percent_off', 'discount_percent', 20,
                             'discount_until', (:'today'::date + interval '3 months')::date - 1),
          'canjea 20 % por 3 meses: el último día es el anterior al aniversario');
select is(public.redeem_promo_code(:'gym', 'TAP-10OFF') ->> 'error', 'PROMO_ALREADY_ACTIVE',
  'con un descuento vigente no se suma otro');
select is((select count(*)::int from public.promo_redemptions where gym_id = :'gym'), 2, 'el dueño ve sus canjes');
select set_config('request.jwt.claims', :'other', true);
select is((select count(*)::int from public.promo_redemptions where gym_id = :'gym'), 0, 'otro dueño no ve los canjes ajenos');
select is((select count(*)::int from public.promo_codes), 0, 'los códigos no se leen desde la app');

-- Facturación con descuento: el monto por defecto descuenta el % mientras dure.
-- En prueba la factura sin monto frena (PLAN_CHANGED_IN_PERIOD, test 37): por un rato es un Max pago de hace un mes.
reset role;
update public.gym_saas_subscriptions set status = 'active', current_period_start = :'today'::date - 30 where gym_id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select (public.admin_issue_saas_invoice(:'gym', :'today', :'today'::date + 30, :'today'::date + 10)) ->> 'invoice_id' as inv1 \gset
select (public.admin_issue_saas_invoice(:'gym', :'today'::date + 200, :'today'::date + 230, :'today'::date + 210)) ->> 'invoice_id' as inv2 \gset
-- 3 meses son 3 facturas mensuales: la del aniversario va a precio de lista.
select (public.admin_issue_saas_invoice(:'gym', (:'today'::date + interval '2 months')::date,
          (:'today'::date + interval '3 months')::date - 1, :'today'::date + 70)) ->> 'invoice_id' as inv_last \gset
select (public.admin_issue_saas_invoice(:'gym', (:'today'::date + interval '3 months')::date,
          (:'today'::date + interval '4 months')::date, :'today'::date + 100)) ->> 'invoice_id' as inv_after \gset
-- Un período de antes del canje pide el monto (20261209040011): un código nuevo pisa las fechas del anterior.
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date - 30, :'today', :'today'::date + 5),
  'P0001', 'PLAN_CHANGED_IN_PERIOD', 'un período de antes del canje no sale solo');
reset role;
update public.gym_saas_subscriptions set status = 'trialing', current_period_start = :'today' where gym_id = :'gym';
select is((select array_agg(i.amount = round(p.monthly_price * 0.8, 2) order by i.period_start)
             from public.saas_invoices i join public.saas_plans p on p.code = 'max'
            where i.id in (:'inv_last', :'inv_after')),
          array[true, false], 'descuenta el 3.er mes y no el 4.º');
select is((select amount from public.saas_invoices where id = :'inv1'),
          (select round(monthly_price * 0.8, 2) from public.saas_plans where code = 'max'),
          'la factura dentro del descuento sale con 20 % menos');
select is((select amount from public.saas_invoices where id = :'inv2'),
          (select monthly_price from public.saas_plans where code = 'max'),
          'la factura después del descuento sale a precio de lista');

-- admin_extend_trial solo con la prueba corriendo.
set local role authenticated;
select set_config('request.jwt.claims', :'sop', true);
select lives_ok(format('select public.admin_extend_trial(%L, current_date + 40, ''v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'')', :'gym'),
  'soporte extiende una prueba en curso');
select throws_ok(format('select public.admin_extend_trial(%L, current_date + 40, ''v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'')', :'gym2'),
  'P0001', 'NOT_IN_TRIAL', 'no se extiende la prueba de un gimnasio que no está en prueba');
reset role;

-- Tarea diaria: prueba por vencer (aviso una sola vez) y prueba vencida (pasa a Gratis).
update public.gym_saas_subscriptions set trial_ends_on = :'today'::date + 3 where gym_id = :'gym';
select private.job_saas_lifecycle();
select private.job_saas_lifecycle();
select is((select count(*)::int from public.notifications
            where gym_id = :'gym' and template = 'trial_ending.v1' and user_id = 'd0000000-0000-4000-8000-000000000081'),
          1, 'la prueba por vencer avisa una vez al dueño');
update public.gym_saas_subscriptions set trial_ends_on = :'today'::date - 1, price_override = 99999 where gym_id = :'gym';
select private.job_saas_lifecycle();
select is((select plan_code || ':' || status || ':' || coalesce(price_override::text, '-')
             from public.gym_saas_subscriptions where gym_id = :'gym'),
          'free:active:-', 'la prueba vencida pasa al plan Gratis y sin el precio especial del plan de la prueba');
select is((select count(*)::int from public.notifications where gym_id = :'gym' and template = 'trial_ended.v1'),
          1, 'avisa que terminó la prueba');
select is((select ok from public.job_runs where job = 'saas_lifecycle' order by id desc limit 1), true, 'la tarea termina sin errores');

-- Exceso: 11 socios activos en el plan Gratis (10).
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_members (gym_id, display_name, source)
select :'gym', 'Socio ' || i, 'manual' from generate_series(1, 11) i;
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
select :'gym', m.id, :'plan', :'today', :'today' from public.gym_members m where m.gym_id = :'gym';
select private.job_saas_lifecycle();
select is((select over_limit_since from public.gym_saas_subscriptions where gym_id = :'gym'), :'today'::date,
  'la tarea marca desde cuándo se pasa del límite');
select is((select payload - 'gym_name' - 'slug' from public.notifications where gym_id = :'gym' and template = 'plan_over_limit.v1'),
          jsonb_build_object('plan_name', 'Free', 'active_members', 11, 'max_active_members', 10,
                             'read_only_on', to_char(:'today'::date + 7, 'DD/MM')),
          'avisa el exceso con la fecha de la solo lectura y sin datos personales');

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.my_gym_access(:'gym') ->> 'writable', 'true', 'durante los 7 días de aviso se puede cargar');
select lives_ok(format($$ select public.create_gym_member(%L, 'Durante el aviso', 'v1:x', %L, '1234') $$, :'gym', repeat('a', 64)),
  'durante el aviso se dan de alta fichas');
reset role;

-- Pasaron los 7 días: solo lectura. Una segunda sede (quedó de una prueba de Max) y una ficha sin plan.
update public.gym_saas_subscriptions set over_limit_since = :'today'::date - 7 where gym_id = :'gym';
insert into public.gym_branches (gym_id, name) values (:'gym', 'Anexo') returning id as anexo \gset
insert into public.gym_members (gym_id, display_name, source) values (:'gym', 'Para archivar', 'manual')
returning id as archivar \gset
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000086', 'promo-equipo@tap.test', now(), 'authenticated', 'authenticated');
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'd0000000-0000-4000-8000-000000000086', 'reception')
returning id as equipo \gset
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.my_gym_access(:'gym') - 'status' - 'subscription_status' - 'plan_code' - 'period_end' - 'trial_ends_on'
          - 'discount_percent' - 'discount_until' - 'courtesy_until' - 'base_plan_name' - 'base_max_active_members',
          jsonb_build_object('plan_name', 'Free', 'active_members', 11, 'max_active_members', 10,
                             'over_limit_since', :'today'::date - 7, 'read_only_on', :'today'::date,
                             'write_block', 'over_limit', 'writable', false),
          'my_gym_access informa la solo lectura por exceso');
select throws_ok(format($$ select public.create_gym_member(%L, 'Bloqueado', 'v1:x', %L, '1234') $$, :'gym', repeat('b', 64)),
  'P0001', 'GYM_OVER_LIMIT', 'en solo lectura no se dan de alta fichas');
select throws_ok(format($$ select public.update_branch(%L, 'Anexo Norte', null, true) $$, :'anexo'),
  'P0001', 'GYM_OVER_LIMIT', 'en solo lectura no se edita una sede');
select lives_ok(format($$ select public.update_branch(%L, 'Anexo', null, false) $$, :'anexo'),
  'en solo lectura se puede desactivar una sede (baja el uso)');
select lives_ok(format($$ select public.archive_gym_member(%L, %L, null) $$, :'gym', :'archivar'),
  'en solo lectura se puede archivar una ficha');
-- Auditoría 4 (A3): sacar gente del equipo baja el uso (si no, no entra en un plan más chico); cambiar un rol, no.
select throws_ok(format($$ select public.change_staff_role(%L, %L, 'trainer') $$, :'gym', :'equipo'),
  'P0001', 'GYM_OVER_LIMIT', 'en solo lectura no se cambia un rol');
select lives_ok(format($$ select public.revoke_staff(%L, %L) $$, :'gym', :'equipo'),
  'en solo lectura se puede sacar a alguien del equipo');
select lives_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym',
                       (select ms.id from public.memberships ms where ms.gym_id = :'gym' and ms.status = 'active' limit 1), :'today'),
  'en solo lectura se pueden dar de baja planes');
select is(public.my_gym_access(:'gym') ->> 'write_block', null, 'al bajar al límite se destraba al instante');
select lives_ok(format($$ select public.create_gym_member(%L, 'Destrabado', 'v1:x', %L, '1234') $$, :'gym', repeat('c', 64)),
  'destrabado, vuelve a cargar');
reset role;
select private.job_saas_lifecycle();
select is((select over_limit_since from public.gym_saas_subscriptions where gym_id = :'gym'), null,
  'la tarea limpia el exceso cuando ya no se pasa');

-- choose_saas_plan: de nuevo 11 socios y en solo lectura; elegir un plan que alcance lo saca.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
select :'gym', m.id, :'plan', :'today', :'today' from public.gym_members m
 where m.gym_id = :'gym' and m.display_name = 'Durante el aviso';
update public.gym_saas_subscriptions set over_limit_since = :'today'::date - 8, price_override = 12345 where gym_id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'other', true);
select throws_ok(format('select public.choose_saas_plan(%L, ''estandar'')', :'gym'), 'P0001', 'FORBIDDEN',
  'otro dueño no elige el plan de tu gimnasio');
select set_config('request.jwt.claims', :'owner', true);
select throws_ok(format('select public.choose_saas_plan(%L, ''inventado'')', :'gym'), 'P0001', 'NOT_FOUND', 'plan inexistente');
select is(public.choose_saas_plan(:'gym', 'estandar'), '{"plan_code": "estandar", "status": "active"}'::jsonb,
  'en solo lectura elige un plan que le alcanza');
select is(public.my_gym_access(:'gym') ->> 'writable', 'true', 'con el plan nuevo vuelve a cargar');
select is(public.choose_saas_plan(:'gym', 'estandar'), '{"plan_code": "estandar", "status": "active"}'::jsonb,
  'elegir el plan que ya tiene no cambia nada');
select throws_ok(format('select public.choose_saas_plan(%L, ''free'')', :'gym'), 'P0001', 'PLAN_TOO_SMALL',
  'no elige un plan que no le alcanza');
reset role;
select is((select plan_code || ':' || status || ':' || coalesce(trial_ends_on::text, '-') || ':'
                  || coalesce(over_limit_since::text, '-') || ':' || coalesce(price_override::text, '-') || ':'
                  || current_period_start
             from public.gym_saas_subscriptions where gym_id = :'gym'),
          'estandar:active:-:-:-:' || :'today',
          'el cambio de plan limpia prueba, exceso y precio especial y arranca el período hoy');
select is((select metadata from public.audit_logs where action = 'saas.plan_choose' and gym_id = :'gym'),
          '{"from": "free", "to": "estandar", "price_override_cleared": 12345}'::jsonb, 'el cambio de plan queda auditado');

-- Un solo gimnasio Free por dueño: también al volver a Free o con una prueba en curso (termina en Free).
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select lives_ok($$ select public.create_gym('Tap Promos B', 'tap-promos-b', 'Central') $$,
  'con el primero en Estándar, crea otro gimnasio en Free');
select throws_ok(format('select public.choose_saas_plan(%L, ''free'')', :'gym'), 'P0001', 'FREE_PLAN_ALREADY_USED',
  'no vuelve a Free si ya tiene otro gimnasio en Free');
select set_config('request.jwt.claims', :'other', true);
select is(public.redeem_promo_code(:'gym2', 'TAP-PLUS15') ->> 'plan_code', 'plus', 'el otro dueño pone su gimnasio en prueba');
select throws_ok($$ select public.create_gym('Tap Promos Otro B', 'tap-promos-otro-b', 'Central') $$,
  'P0001', 'FREE_PLAN_ALREADY_USED', 'con un gimnasio en prueba no crea otro en Free');
select set_config('request.jwt.claims', :'fin', true);
select lives_ok(format('select public.admin_change_gym_plan(%L, ''plus'', ''v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'')', :'gym2'),
  'finanzas le pone un plan pago al gimnasio en prueba');
reset role;
select is((select plan_code || ':' || status || ':' || coalesce(trial_ends_on::text, '-')
             from public.gym_saas_subscriptions where gym_id = :'gym2'),
          'plus:active:-', 'el plan de la Admin termina la prueba (la tarea diaria no lo pasa a Free)');

-- Admin: ficha, lista de códigos, canjes, embudo y tablero.
set local role authenticated;
select set_config('request.jwt.claims', :'sop', true);
select is((select jsonb_array_length(d -> 'promos') || ':' || (d ->> 'discount_percent')
             from public.admin_gym_detail(:'gym') d), '2:20', 'la ficha muestra los códigos usados y el descuento');
select is((select (c ->> 'redemptions')::int from jsonb_array_elements(public.admin_list_promo_codes()) c
            where c ->> 'code' = 'TAP-MAX30'), 1, 'la lista de códigos cuenta los usos');
select is((select r ->> 'slug' from jsonb_array_elements(public.admin_promo_redemptions(:'max30')) r), 'tap-promos',
  'los canjes de un código traen el gimnasio');
select is((select (f ->> 'with_promo')::int >= 1 and (f ->> 'created')::int >= 2
                  and (f -> 'recent' -> 0) ?& array['gym_id', 'name', 'slug', 'created_at', 'plan_code', 'plan_name', 'status', 'step', 'promo_code']
             from public.admin_signup_funnel(30) f), true, 'el embudo cuenta altas y canjes');
select throws_ok($$ select public.admin_signup_funnel(0) $$, 'P0001', 'INVALID_INPUT', 'el embudo pide de 1 a 365 días');
select ok(public.admin_overview() ?& array['gyms_trialing', 'gyms_read_only_over_limit', 'gyms_in_over_limit_grace'],
  'el tablero trae prueba y exceso');
reset role;

select * from finish();
rollback;
