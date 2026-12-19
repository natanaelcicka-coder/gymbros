-- Cortesía (20261130000001): el superadmin regala el plan más completo hasta una fecha. Funciones y límites
-- leen el plan efectivo; la plata lee el plan propio y no cobra mientras dura. El paso del tiempo se simula
-- moviendo courtesy_from/until, y el tope del plan se baja acá adentro para no crear cientos de socios.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(103);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('d0000000-0000-4000-8000-000000000' || n)::uuid, 'cortesia-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(281, 287) n;
insert into public.platform_staff (user_id, role) values
  ('d0000000-0000-4000-8000-000000000282', 'finance'),
  ('d0000000-0000-4000-8000-000000000283', 'support'),
  ('d0000000-0000-4000-8000-000000000284', 'readonly'),
  ('d0000000-0000-4000-8000-000000000285', 'superadmin');

-- amr: TOTP recién verificado, como después de pedir el código en la Admin (20261213050003). La hora es de 2100 para que no venza en medio del test.
\set owner  '{"sub":"d0000000-0000-4000-8000-000000000281","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set fin    '{"sub":"d0000000-0000-4000-8000-000000000282","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sop    '{"sub":"d0000000-0000-4000-8000-000000000283","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set ro     '{"sub":"d0000000-0000-4000-8000-000000000284","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sup    '{"sub":"d0000000-0000-4000-8000-000000000285","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set sup1   '{"sub":"d0000000-0000-4000-8000-000000000285","aal":"aal1","role":"authenticated"}'
\set owner2 '{"sub":"d0000000-0000-4000-8000-000000000286","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'
\set owner3 '{"sub":"d0000000-0000-4000-8000-000000000287","aal":"aal2","role":"authenticated","amr":[{"method":"totp","timestamp":4102444800}]}'

-- Tres gimnasios: uno en Estándar (ya eligió plan), uno en prueba y uno que ya paga Max.
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select public.create_gym('Tap Cortesia', 'tap-cortesia', 'Central') as gym \gset
select set_config('request.jwt.claims', :'owner2', true);
select public.upsert_my_profile('Dueño prueba', true, 't1', 'p1');
select public.create_gym('Tap Cortesia Prueba', 'tap-cortesia-prueba', 'Central') as gym2 \gset
select set_config('request.jwt.claims', :'owner3', true);
select public.upsert_my_profile('Dueño Max', true, 't1', 'p1');
select public.create_gym('Tap Cortesia Max', 'tap-cortesia-max', 'Central') as gym3 \gset
reset role;
select private.gym_today(:'gym') as today \gset
-- Eligió Estándar hace dos meses: las facturas de días anteriores a hoy salen con su precio (test 37).
update public.gym_saas_subscriptions set plan_code = 'estandar', current_period_start = :'today'::date - 60 where gym_id = :'gym';
update public.gym_saas_subscriptions set plan_code = 'max', status = 'trialing', trial_ends_on = :'today'::date + 10
 where gym_id = :'gym2';
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gym3';
select monthly_price as p_estandar from public.saas_plans where code = 'estandar' \gset
select monthly_price as p_plus from public.saas_plans where code = 'plus' \gset
select monthly_price as p_max from public.saas_plans where code = 'max' \gset

-- 1. Estructura y permisos de la base.
select is((select count(*)::int from information_schema.columns
            where table_schema = 'public' and table_name = 'gym_saas_subscriptions'
              and column_name in ('courtesy_plan_code', 'courtesy_from', 'courtesy_until')),
          3, 'la suscripción tiene las 3 columnas de la cortesía');
select throws_ok(format('update public.gym_saas_subscriptions set courtesy_until = %L where gym_id = %L', :'today', :'gym'),
  '23514', null, 'el trío de la cortesía va completo o vacío');
select throws_ok(format($$ update public.gym_saas_subscriptions
                              set courtesy_plan_code = 'max', courtesy_from = %L, courtesy_until = %L where gym_id = %L $$,
                        :'today', :'today'::date - 1, :'gym'),
  '23514', null, 'la cortesía no termina antes de empezar');
select ok(not has_function_privilege('authenticated', 'private.gym_plan_code(uuid)', 'EXECUTE'),
  'un usuario no ejecuta private.gym_plan_code');
select ok(not has_function_privilege('authenticated', 'private.gym_courtesy_until(uuid)', 'EXECUTE'),
  'un usuario no ejecuta private.gym_courtesy_until');
select ok(not has_function_privilege('anon', 'public.admin_set_gym_courtesy(uuid, date)', 'EXECUTE'),
  'anon no ejecuta admin_set_gym_courtesy');
select ok(not has_table_privilege('authenticated', 'public.gym_saas_subscriptions', 'UPDATE'),
  'un usuario no escribe la suscripción (ni la cortesía) directo');

-- 2. Guardia del plan efectivo (lista cerrada): solo estas funciones comparan contra el plan PROPIO, y son las
-- de la plata, la prueba y los códigos. Una función nueva que lea un tope o un nombre del plan propio aparece
-- acá: si decide funciones o límites tiene que usar private.gym_plan_code.
select is(
  (select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname) from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosrc ~ '\.(code|plan_code)\s*=\s*\w+\.plan_code\M'),
  -- choose_saas_plan compara el plan nuevo con el contratado para saber si achica equipo o sedes (20261213020003).
  array['private.job_saas_lifecycle', 'public.admin_gym_detail', 'public.admin_issue_saas_invoice',
        'public.admin_list_promo_codes', 'public.admin_overview', 'public.admin_set_gym_courtesy',
        'public.admin_signup_funnel', 'public.check_promo_code', 'public.choose_saas_plan', 'public.my_gym_access',
        'public.redeem_promo_code'],
  'solo la lista conocida lee el plan propio');
select is(
  (select array_agg(f.name order by f.name)
     from unnest(array['private.gym_has_feature', 'private.gym_write_block', 'private.assert_branch_slot',
                       'private.assert_export_slot', 'private.job_saas_lifecycle', 'public.create_membership',
                       'public.invite_staff', 'public.accept_staff_invite', 'public.my_gym_plan', 'public.my_gym_access',
                       'public.admin_overview', 'public.admin_gym_detail', 'public.admin_list_gyms']) f(name)
    where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname || '.' || p.proname = f.name and p.prosrc like '%private.gym_plan_code(%')),
  null, 'lo que decide funciones y límites usa el plan efectivo');

-- 3. Permisos: solo superadmin y con segundo factor.
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'), 'P0001', 'FORBIDDEN',
  'el dueño del gimnasio no se da una cortesía');
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'), 'P0001', 'FORBIDDEN',
  'finanzas no da cortesías');
select set_config('request.jwt.claims', :'sop', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'), 'P0001', 'FORBIDDEN',
  'soporte no da cortesías');
select set_config('request.jwt.claims', :'ro', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'), 'P0001', 'FORBIDDEN',
  'solo lectura no da cortesías');
select set_config('request.jwt.claims', :'sup1', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'), 'P0001', 'MFA_REQUIRED',
  'el superadmin sin segundo factor tampoco');

-- 4. Validaciones.
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.admin_set_gym_courtesy(null, %L)', :'today'), 'P0001', 'INVALID_INPUT',
  'pide el gimnasio');
select throws_ok(format('select public.admin_set_gym_courtesy(gen_random_uuid(), %L)', :'today'), 'P0001', 'NOT_FOUND',
  'un gimnasio inexistente es NOT_FOUND');
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date - 1), 'P0001', 'INVALID_INPUT',
  'la fecha no puede ser ayer');
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 367), 'P0001', 'INVALID_INPUT',
  'la fecha no pasa de un año');
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym2', :'today'::date + 30), 'P0001', 'GYM_IN_TRIAL',
  'a un gimnasio en prueba no se le da');
select throws_ok(format('select public.admin_set_gym_courtesy(%L, null)', :'gym'), 'P0001', 'INVALID_INPUT',
  'quitar sin cortesía vigente es un error (no responde "se quitó")');
reset role;
update public.gyms set status = 'suspended' where id = :'gym3';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym3', :'today'::date + 30), 'P0001', 'GYM_NOT_WRITABLE',
  'a un gimnasio suspendido no se le da');
reset role;
update public.gyms set status = 'active' where id = :'gym3';
update public.gym_saas_subscriptions set status = 'suspended' where gym_id = :'gym3';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym3', :'today'::date + 30), 'P0001', 'GYM_NOT_WRITABLE',
  'con la suscripción suspendida tampoco');
reset role;
update public.gym_saas_subscriptions set status = 'active' where gym_id = :'gym3';

-- 5. Otorgar a un Estándar que venía con una marca vieja de exceso y una factura ya emitida que pisa las fechas.
update public.gym_saas_subscriptions set over_limit_since = :'today'::date - 20 where gym_id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select (public.admin_issue_saas_invoice(:'gym', :'today'::date - 5, :'today'::date + 25, :'today'::date + 10)) ->> 'invoice_id' as inv_pre \gset
select set_config('request.jwt.claims', :'sup', true);
select o ->> 'mrr' as mrr0, o -> 'gyms_by_plan' as by_plan0 from public.admin_overview() o \gset
reset role;
select to_jsonb(i) as inv_pre_row from public.saas_invoices i where i.id = :'inv_pre' \gset

set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym', :'today'),
          jsonb_build_object('courtesy_until', :'today'::date, 'plan_name', 'Max', 'open_invoices', 1),
          'el superadmin da la cortesía hasta hoy y avisa la factura que ya pisa esas fechas');
select is(:'mrr0'::numeric - (o ->> 'mrr')::numeric, :'p_estandar'::numeric, 'el ingreso mensual baja justo el precio de ese gimnasio')
  from public.admin_overview() o;
select is(public.admin_overview() -> 'gyms_by_plan', :'by_plan0'::jsonb, 'gimnasios por plan no cambia (cuenta el plan propio)');
select is(public.admin_overview() ->> 'gyms_in_courtesy', '1', 'el tablero cuenta el gimnasio en cortesía');
reset role;
select is((select plan_code || ':' || courtesy_plan_code || ':' || courtesy_from || ':' || courtesy_until || ':'
                  || coalesce(over_limit_since::text, '-')
             from public.gym_saas_subscriptions where gym_id = :'gym'),
          'estandar:max:' || :'today' || ':' || :'today' || ':-',
          'el plan propio sigue igual, queda la cortesía y se limpia la marca vieja de exceso');
select is(private.gym_plan_code(:'gym'), 'max', 'el plan efectivo es Max');
select is((select jsonb_agg(jsonb_build_object('reason', reason, 'actor_kind', actor_kind, 'metadata', metadata))
             from public.audit_logs where action = 'admin.gym_courtesy' and gym_id = :'gym'),
          jsonb_build_array(jsonb_build_object('reason', null, 'actor_kind', 'platform', 'metadata',
            jsonb_build_object('to', :'today'::date, 'plan', 'max', 'base_plan', 'estandar'))),
          'queda auditado sin motivo y como acción de la plataforma');
select is((select jsonb_agg(payload) from public.notifications
            where gym_id = :'gym' and template = 'courtesy_granted.v1' and user_id = 'd0000000-0000-4000-8000-000000000281'),
          jsonb_build_array(jsonb_build_object('gym_name', 'Tap Cortesia', 'slug', 'tap-cortesia', 'plan_name', 'Max',
                                               'base_plan_name', 'Estándar', 'courtesy_until', :'today'::date)),
          'el dueño recibe un aviso, sin montos');
select is((select array_agg(channel order by channel) from public.notification_deliveries
            where gym_id = :'gym' and template = 'courtesy_granted.v1'),
          array['email', 'push'], 'el aviso también sale por email y push');

-- 6. Avisos: la misma fecha no hace nada; cambiarla avisa; volver a una fecha ya usada también avisa.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym', :'today'),
          jsonb_build_object('courtesy_until', :'today'::date, 'plan_name', 'Max', 'open_invoices', 1),
          'repetir la misma fecha devuelve el estado actual');
reset role;
select is((select count(*) from public.audit_logs where action = 'admin.gym_courtesy' and gym_id = :'gym') || ':'
          || (select count(*) from public.notifications where gym_id = :'gym' and template = 'courtesy_granted.v1'),
          '1:1', 'y no audita ni avisa de nuevo');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym', :'today'::date + 30) ->> 'courtesy_until', (:'today'::date + 30)::text,
  'cambia la fecha');
select lives_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 10), 'la acorta');
select lives_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 30),
  'y vuelve a una fecha que ya había tenido');
reset role;
select is((select count(*)::int from public.notifications where gym_id = :'gym' and template = 'courtesy_granted.v1'),
          4, 'cada cambio de fecha avisa, también al volver a una fecha ya usada');
select is((select metadata from public.audit_logs where action = 'admin.gym_courtesy' and gym_id = :'gym'
            order by id desc limit 1),
          jsonb_build_object('from', :'today'::date + 10, 'to', :'today'::date + 30, 'plan', 'max', 'base_plan', 'estandar'),
          'el cambio de fecha audita desde y hasta');
select is((select courtesy_from from public.gym_saas_subscriptions where gym_id = :'gym'), :'today'::date,
  'cambiar la fecha conserva el "desde"');

-- Lo que ve el gimnasio: plan efectivo Max, hasta cuándo, y su plan propio para el cartel.
select is(private.gym_has_feature(:'gym', 'auto_rules') and private.gym_has_feature(:'gym', 'multi_branch'), true,
  'tiene las funciones solo-Max');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.my_gym_access(:'gym') - 'status' - 'subscription_status' - 'period_end' - 'trial_ends_on'
          - 'discount_percent' - 'discount_until' - 'active_members',
          jsonb_build_object('plan_code', 'max', 'plan_name', 'Max', 'max_active_members', null,
                             'over_limit_since', null, 'read_only_on', null, 'write_block', null, 'writable', true,
                             'courtesy_until', :'today'::date + 30, 'base_plan_name', 'Estándar',
                             'base_max_active_members', 100),
          'my_gym_access informa el plan efectivo, la cortesía y el plan propio');
select is(jsonb_build_object('code', p -> 'plan_code', 'name', p -> 'plan_name', 'auto_rules', p #> '{features,auto_rules,enabled}',
                             'members', p #> '{limits,members,max}', 'staff', p #> '{limits,staff,max}',
                             'branches', p #> '{limits,branches,max}', 'csv', p #> '{limits,csv_exports_today,max}'),
          '{"code": "max", "name": "Max", "auto_rules": true, "members": null, "staff": null, "branches": null, "csv": null}'::jsonb,
          'my_gym_plan devuelve Max, sus funciones y sin topes')
  from public.my_gym_plan(:'gym') p;

-- 9. Plata: una factura que toca la cortesía no sale con el precio automático.
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date + 5, :'today'::date + 20, :'today'::date + 15),
  'P0001', 'GYM_IN_COURTESY', 'un período adentro de la cortesía no se emite sin monto');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date - 10, :'today', :'today'::date + 15),
  'P0001', 'GYM_IN_COURTESY', 'un período que pisa el primer día tampoco');
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date + 30, :'today'::date + 50, :'today'::date + 40),
  'P0001', 'GYM_IN_COURTESY', 'ni uno que pisa el último día');
select (public.admin_issue_saas_invoice(:'gym', :'today'::date - 40, :'today'::date - 1, :'today'::date + 5, null, true)) ->> 'invoice_id' as inv_before \gset
select (public.admin_issue_saas_invoice(:'gym', :'today'::date + 6, :'today'::date + 20, :'today'::date + 15, 0, true)) ->> 'invoice_id' as inv_zero \gset
reset role;
select is((select plan_code || ':' || amount from public.saas_invoices where id = :'inv_before'),
          'estandar:' || :'p_estandar', 'el período anterior a la cortesía se emite con el plan y el precio propios');
select is((select amount from public.saas_invoices where id = :'inv_zero'), 0::numeric(12,2),
  'con el monto escrito a mano (acá 0) sí se emite');
select is((select to_jsonb(i) from public.saas_invoices i where i.id = :'inv_pre'), :'inv_pre_row'::jsonb,
  'la factura emitida antes de la cortesía queda idéntica');

-- 12. Durante la cortesía no se canjean códigos (ni días gratis ni descuento) y la suscripción no se toca.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_create_promo_code('CORT-PLUS15', 'free_days', 'plus', 15, null, null, null, null, null);
select public.admin_create_promo_code('CORT-20OFF', 'percent_off', null, null, 20, 3, null, null, null);
reset role;
select to_jsonb(s) as sub_before from public.gym_saas_subscriptions s where s.gym_id = :'gym' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.redeem_promo_code(:'gym', 'CORT-PLUS15'), '{"error": "PROMO_ALREADY_ACTIVE"}'::jsonb,
  'en cortesía no se canjean días gratis');
select is(public.redeem_promo_code(:'gym', 'CORT-20OFF'), '{"error": "PROMO_ALREADY_ACTIVE"}'::jsonb,
  'ni un descuento');
reset role;
select is((select to_jsonb(s) from public.gym_saas_subscriptions s where s.gym_id = :'gym'), :'sub_before'::jsonb,
  'el canje rechazado no toca la suscripción');

-- 11. Cambio de plan durante la cortesía: cambia solo el plan propio.
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_change_gym_plan(:'gym', 'free', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') ->> 'plan_code', 'free',
  'la Admin le cambia el plan durante la cortesía');
reset role;
select is((select plan_code || ':' || courtesy_until from public.gym_saas_subscriptions where gym_id = :'gym') || ':'
          || private.gym_plan_code(:'gym'),
          'free:' || (:'today'::date + 30) || ':max', 'cambia el plan propio y la cortesía sigue');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select is(public.choose_saas_plan(:'gym', 'plus'), '{"plan_code": "plus", "status": "active"}'::jsonb,
  'el dueño elige otro plan durante la cortesía');
select is((a ->> 'plan_name') || ':' || (a ->> 'base_plan_name') || ':' || (a ->> 'courtesy_until'),
          'Max:Plus:' || (:'today'::date + 30), 'sigue en Max y el cartel ya nombra el plan nuevo')
  from public.my_gym_access(:'gym') a;
reset role;

-- 5 (sigue). Con Plus bajado a 1 socio y 1 persona de equipo, en cortesía pasa de los topes de su plan.
update public.saas_plans set max_active_members = 1, max_staff = 1 where code = 'plus';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 10000, :'today'::date - 30);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Uno', 'manual', 'active')
returning id as m1 \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Dos', 'manual', 'active')
returning id as m2 \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Tres', 'manual', 'active')
returning id as m3 \gset
set local role authenticated;
-- La base de "gimnasios al límite" se toma con el tope ya bajado: otros gimnasios en Plus pueden entrar en la cuenta.
select set_config('request.jwt.claims', :'sup', true);
select public.admin_overview() ->> 'gyms_at_limit' as at_limit0 \gset
select set_config('request.jwt.claims', :'owner', true);
select lives_ok(format('select public.create_membership(%L, %L, %L, %L)', :'gym', :'m1', :'plan', :'today'),
  'da de alta al primer socio');
select lives_ok(format('select public.create_membership(%L, %L, %L, %L)', :'gym', :'m2', :'plan', :'today'),
  'y a un segundo, por encima del tope de su plan propio');
select lives_ok(format($$ select public.invite_staff(%L, encode(sha256('uno@tap.test'::bytea), 'hex'), 'u•••@tap.test', 'trainer') $$, :'gym'),
  'invita equipo por encima del tope de su plan propio');
select lives_ok(format($$ select public.create_branch(%L, 'Sede 2', null) $$, :'gym'), 'crea la segunda sede');
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_overview() ->> 'gyms_at_limit', :'at_limit0', 'en cortesía no cuenta como gimnasio al límite');
select is((select l.plan_code || ':' || coalesce(l.max_active_members::text, 'sin tope')
             from public.admin_list_gyms('tap-cortesia', 50, 0) l where l.gym_id = :'gym'),
          'plus:sin tope', 'la lista de gimnasios trae el plan propio y el tope efectivo');
select is(jsonb_build_object('plan_code', d -> 'plan_code', 'plan_name', d -> 'plan_name', 'max', d -> 'max_active_members',
                             'from', d -> 'courtesy_from', 'until', d -> 'courtesy_until', 'active', d -> 'courtesy_active',
                             'eff_name', d -> 'effective_plan_name', 'eff_max', d -> 'effective_max_active_members'),
          jsonb_build_object('plan_code', 'plus', 'plan_name', 'Plus', 'max', 1, 'from', :'today'::date,
                             'until', :'today'::date + 30, 'active', true, 'eff_name', 'Max', 'eff_max', null),
          'la ficha trae el plan propio, la cortesía y el plan efectivo')
  from public.admin_gym_detail(:'gym') d;

-- 13. A un gimnasio que ya paga Max también se le puede dar: deja de sumar al ingreso mensual.
select public.admin_overview() ->> 'mrr' as mrr1 \gset
select is(public.admin_set_gym_courtesy(:'gym3', :'today'::date + 3) ->> 'plan_name', 'Max', 'a un gimnasio que ya paga Max se le da');
select is(:'mrr1'::numeric - (public.admin_overview() ->> 'mrr')::numeric, :'p_max'::numeric, 'y deja de sumar su precio');
reset role;

-- 8. Tarea diaria: 3 días antes del fin avisa una sola vez; si hoy supera su plan propio, lo dice.
update public.gym_saas_subscriptions set courtesy_until = :'today'::date + 3 where gym_id = :'gym';
select private.job_saas_lifecycle();
select private.job_saas_lifecycle();
select is((select ok from public.job_runs where job = 'saas_lifecycle' order by id desc limit 1), true, 'la tarea termina sin errores');
select is((select jsonb_agg(payload) from public.notifications
            where gym_id = :'gym' and template = 'courtesy_ending.v1' and user_id = 'd0000000-0000-4000-8000-000000000281'),
          jsonb_build_array(jsonb_build_object('gym_name', 'Tap Cortesia', 'slug', 'tap-cortesia', 'plan_name', 'Max',
                                               'base_plan_name', 'Plus', 'courtesy_until', :'today'::date + 3,
                                               'active_members', 2, 'max_active_members', 1)),
          'avisa una sola vez aunque corra dos veces, con los socios de más sobre su plan');
select is((select jsonb_agg(payload - 'gym_name' - 'slug') from public.notifications
            where gym_id = :'gym3' and template = 'courtesy_ending.v1'),
          jsonb_build_array(jsonb_build_object('plan_name', 'Max', 'base_plan_name', 'Max', 'courtesy_until', :'today'::date + 3)),
          'sin exceso el aviso no trae cantidades');
select is((select over_limit_since from public.gym_saas_subscriptions where gym_id = :'gym'), null,
  'en cortesía la tarea no marca exceso');

-- 7. Vencimiento: el último día sigue vigente; al día siguiente manda el plan propio en todo.
update public.gym_saas_subscriptions set courtesy_from = :'today'::date - 10, courtesy_until = :'today' where gym_id = :'gym';
select is(private.gym_plan_code(:'gym') || ':' || private.gym_courtesy_until(:'gym'), 'max:' || :'today',
  'el día de la fecha de fin sigue en cortesía');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_overview() ->> 'mrr' as mrr2 \gset
reset role;
update public.gym_saas_subscriptions set courtesy_until = :'today'::date - 1 where gym_id = :'gym';
select is(private.gym_plan_code(:'gym') || ':' || coalesce(private.gym_courtesy_until(:'gym')::text, '-'), 'plus:-',
  'al día siguiente vuelve solo a su plan (el que eligió durante la cortesía)');
select is(private.gym_has_feature(:'gym', 'auto_rules') or private.gym_has_feature(:'gym', 'multi_branch'), false,
  'las funciones solo-Max se apagan');
select is(private.gym_write_block(:'gym'), null, 'no queda en solo lectura el primer día');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select throws_ok(format('select public.create_membership(%L, %L, %L, %L)', :'gym', :'m3', :'plan', :'today'),
  'P0001', 'PLAN_LIMIT_REACHED', 'ya no suma socios por encima de su plan');
select throws_ok(format($$ select public.invite_staff(%L, encode(sha256('dos@tap.test'::bytea), 'hex'), 'd•••@tap.test', 'trainer') $$, :'gym'),
  'P0001', 'STAFF_LIMIT_REACHED', 'ni equipo');
select throws_ok(format($$ select public.create_branch(%L, 'Sede 3', null) $$, :'gym'),
  'P0001', 'BRANCHES_NOT_IN_PLAN', 'ni sedes');
select is((a ->> 'plan_name') || ':' || (a ->> 'max_active_members') || ':' || coalesce(a ->> 'courtesy_until', '-'), 'Plus:1:-',
  'my_gym_access vuelve al plan propio y sin cortesía')
  from public.my_gym_access(:'gym') a;
select set_config('request.jwt.claims', :'sup', true);
select is(((o ->> 'mrr')::numeric - :'mrr2'::numeric) || ':' || ((o ->> 'gyms_at_limit')::int - :'at_limit0'::int),
          :'p_plus'::numeric || ':1', 'vuelve a sumar al ingreso mensual y ahora sí cuenta como gimnasio al límite')
  from public.admin_overview() o;
select is(public.admin_gym_detail(:'gym') -> 'courtesy_active', 'false'::jsonb, 'la ficha la muestra como terminada');
reset role;
select private.job_saas_lifecycle();
select is((select over_limit_since from public.gym_saas_subscriptions where gym_id = :'gym'), :'today'::date,
  'esa noche la tarea marca el exceso sobre su plan');
select is((select payload - 'gym_name' - 'slug' - 'read_only_on' from public.notifications
            where gym_id = :'gym' and template = 'plan_over_limit.v1'),
          '{"plan_name": "Plus", "active_members": 2, "max_active_members": 1}'::jsonb, 'y avisa el exceso');
update public.gym_saas_subscriptions set over_limit_since = :'today'::date - 7 where gym_id = :'gym';
select is(private.gym_write_block(:'gym'), 'over_limit', 'a los 7 días sin bajar queda en solo lectura');
select is((select count(*) from public.memberships where gym_id = :'gym' and status = 'active') || ':'
          || (select count(*) from public.gym_branches where gym_id = :'gym' and active) || ':'
          || (select count(*) from public.gym_staff_invites where gym_id = :'gym' and revoked_at is null),
          '2:2:1', 'los socios, las sedes y el equipo cargados siguen estando');

-- La guardia de facturas sigue cubriendo la cortesía ya terminada; después de ella se factura normal.
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date - 12, :'today'::date - 6, :'today'::date + 15),
  'P0001', 'GYM_IN_COURTESY', 'los días de una cortesía terminada siguen sin facturarse en automático');
select lives_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, null, true)', :'gym', :'today', :'today'::date + 30, :'today'::date + 15),
  'el período posterior a la cortesía se factura sin escribir el monto');
-- 12 (sigue). Terminada la cortesía, los códigos vuelven a funcionar.
select set_config('request.jwt.claims', :'owner', true);
select is(public.redeem_promo_code(:'gym', 'CORT-20OFF') ->> 'discount_percent', '20', 'sin cortesía el descuento se canjea');

-- 10. Volver a darla el día siguiente al fin conserva el "desde"; quitarla la deja "hasta ayer".
select set_config('request.jwt.claims', :'sup', true);
select lives_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 5), 'se la vuelve a dar');
reset role;
select is((select courtesy_from || ':' || courtesy_until || ':' || coalesce(over_limit_since::text, '-')
             from public.gym_saas_subscriptions where gym_id = :'gym'),
          (:'today'::date - 10) || ':' || (:'today'::date + 5) || ':-',
          'si la anterior terminó ayer conserva el "desde" (y limpia el exceso)');
select count(*) as granted_before from public.notifications where gym_id = :'gym' and template = 'courtesy_granted.v1' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym', null), '{"courtesy_until": null}'::jsonb, 'el superadmin la quita antes de tiempo');
reset role;
select is((select courtesy_plan_code || ':' || courtesy_from || ':' || courtesy_until
             from public.gym_saas_subscriptions where gym_id = :'gym') || ':' || private.gym_plan_code(:'gym'),
          'max:' || (:'today'::date - 10) || ':' || (:'today'::date - 1) || ':plus',
          'quitar una cortesía empezada antes la deja terminada ayer y vuelve a su plan en el acto');
select is((select metadata from public.audit_logs where action = 'admin.gym_courtesy' and gym_id = :'gym'
            order by id desc limit 1),
          jsonb_build_object('from', :'today'::date + 5, 'to', null), 'quitarla queda auditado');
select is((select count(*) from public.notifications where gym_id = :'gym' and template = 'courtesy_granted.v1'),
          :'granted_before'::bigint, 'quitarla no le avisa al gimnasio');
set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L)', :'gym', :'today'::date - 9, :'today'::date - 2, :'today'::date + 15),
  'P0001', 'GYM_IN_COURTESY', 'los días usados de una cortesía quitada siguen sin facturarse en automático');
select set_config('request.jwt.claims', :'sup', true);
select lives_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 5), 'y se la vuelve a dar el mismo día');
reset role;
select is((select courtesy_from from public.gym_saas_subscriptions where gym_id = :'gym'), :'today'::date - 10,
  'volver a darla el mismo día conserva el "desde"');

-- Con un hueco de días en el medio el "desde" arranca de nuevo (atajo documentado en la migración).
update public.gym_saas_subscriptions set courtesy_until = :'today'::date - 3 where gym_id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select lives_ok(format('select public.admin_set_gym_courtesy(%L, %L)', :'gym', :'today'::date + 5), 'una cortesía nueva después de un hueco');
reset role;
select is((select courtesy_from from public.gym_saas_subscriptions where gym_id = :'gym'), :'today'::date,
  'arranca hoy');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym', null), '{"courtesy_until": null}'::jsonb, 'quitar una cortesía que empezó hoy');
reset role;
select is((select courtesy_plan_code is null and courtesy_from is null and courtesy_until is null
             from public.gym_saas_subscriptions where gym_id = :'gym'), true, 'la borra entera');

-- 13 (sigue). Suspendido con la cortesía en curso: manda "suspendido" y se la puede quitar.
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select public.admin_overview() ->> 'gyms_in_courtesy' as ct_active \gset
reset role;
update public.gyms set status = 'suspended' where id = :'gym3';
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_overview() ->> 'gyms_in_courtesy', :'ct_active',
  'suspendido sigue contando en cortesía: es lo que explica que no sume al ingreso mensual');
reset role;
select is(private.gym_write_block(:'gym3') || ':' || private.gym_plan_code(:'gym3'), 'suspended:max',
  'suspendido en cortesía: no escribe y el reloj de la cortesía sigue');
set local role authenticated;
select set_config('request.jwt.claims', :'sup', true);
select is(public.admin_set_gym_courtesy(:'gym3', null), '{"courtesy_until": null}'::jsonb,
  'a un gimnasio suspendido se le puede quitar');
reset role;

-- El último día se mide con la fecha del gimnasio, no con la de la sesión: dos zonas que nunca comparten fecha.
update public.gyms set timezone = 'Etc/GMT+12' where id = :'gym3';
update public.gym_saas_subscriptions
   set courtesy_plan_code = 'max', courtesy_from = private.gym_today(:'gym3'), courtesy_until = private.gym_today(:'gym3')
 where gym_id = :'gym3';
select is(private.gym_courtesy_until(:'gym3'), private.gym_today(:'gym3'), 'el último día vale entero en la zona del gimnasio');
update public.gyms set timezone = 'Pacific/Kiritimati' where id = :'gym3';
select is(private.gym_courtesy_until(:'gym3'), null, 'en una zona donde ya es otro día, venció');

select * from finish();
rollback;
