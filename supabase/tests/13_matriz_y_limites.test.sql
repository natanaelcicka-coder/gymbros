-- P1 · Matriz y límites (20261123000002): qué frena cada plan, equipo, CSV por día, socios al 100 %,
-- bajar de plan sin perder nada, fin de la prueba, marca en el carnet y Admin → Planes.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(55);

-- 1. La matriz: 4 planes × 13 funciones (early_access y roadmap_votes desde P2, owner_report desde P3, cash_alerts desde P4, revenue_projection desde P5, auto_rules desde P6, chain desde cadenas; solo Max).
select results_eq(
  $$ select plan_code, feature, enabled from public.saas_plan_features order by plan_code, feature $$,
  $$ values
       ('estandar'::text, 'auto_rules'::text, false), ('estandar', 'cash_alerts', false), ('estandar', 'chain', false), ('estandar', 'csv_export', true), ('estandar', 'custom_branding', true),
       ('estandar', 'early_access', false),
       ('estandar', 'medical_clearance', true), ('estandar', 'member_import', true),
       ('estandar', 'multi_branch', false), ('estandar', 'owner_report', false), ('estandar', 'revenue_projection', false), ('estandar', 'roadmap_votes', false),
       ('estandar', 'scheduled_price_increases', true),
       ('free', 'auto_rules', false), ('free', 'cash_alerts', false), ('free', 'chain', false), ('free', 'csv_export', false), ('free', 'custom_branding', false), ('free', 'early_access', false),
       ('free', 'medical_clearance', false), ('free', 'member_import', false),
       ('free', 'multi_branch', false), ('free', 'owner_report', false), ('free', 'revenue_projection', false), ('free', 'roadmap_votes', false), ('free', 'scheduled_price_increases', false),
       ('max', 'auto_rules', true), ('max', 'cash_alerts', true), ('max', 'chain', true), ('max', 'csv_export', true), ('max', 'custom_branding', true), ('max', 'early_access', true),
       ('max', 'medical_clearance', true), ('max', 'member_import', true),
       ('max', 'multi_branch', true), ('max', 'owner_report', true), ('max', 'revenue_projection', true), ('max', 'roadmap_votes', true), ('max', 'scheduled_price_increases', true),
       ('plus', 'auto_rules', false), ('plus', 'cash_alerts', false), ('plus', 'chain', false), ('plus', 'csv_export', true), ('plus', 'custom_branding', true), ('plus', 'early_access', false),
       ('plus', 'medical_clearance', true), ('plus', 'member_import', true),
       ('plus', 'multi_branch', false), ('plus', 'owner_report', false), ('plus', 'revenue_projection', false), ('plus', 'roadmap_votes', false), ('plus', 'scheduled_price_increases', true) $$,
  'la matriz de funciones es la aceptada');
select results_eq(
  $$ select code, max_staff, max_csv_exports_per_day from public.saas_plans order by sort_order $$,
  $$ values ('free'::text, 2, 10), ('estandar', 5, 10), ('plus', 15, 30), ('max', null::int, null::int) $$,
  'equipo 2/5/15/sin tope y CSV 10/10/30/sin tope');

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('d0000000-0000-4000-8000-000000000' || n)::uuid, 'mxl-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(131, 145) n;
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000145', 'superadmin');

\set of    '{"sub":"d0000000-0000-4000-8000-000000000131","aal":"aal2","role":"authenticated"}'
\set socio '{"sub":"d0000000-0000-4000-8000-000000000133","aal":"aal2","role":"authenticated"}'
\set os1   '{"sub":"d0000000-0000-4000-8000-000000000134","aal":"aal2","role":"authenticated"}'
\set os2   '{"sub":"d0000000-0000-4000-8000-000000000135","aal":"aal2","role":"authenticated"}'
\set os3   '{"sub":"d0000000-0000-4000-8000-000000000136","aal":"aal2","role":"authenticated"}'
\set os4   '{"sub":"d0000000-0000-4000-8000-000000000137","aal":"aal2","role":"authenticated"}'
\set oc1   '{"sub":"d0000000-0000-4000-8000-000000000140","aal":"aal2","role":"authenticated"}'
\set oc2   '{"sub":"d0000000-0000-4000-8000-000000000141","aal":"aal2","role":"authenticated"}'
\set oc3   '{"sub":"d0000000-0000-4000-8000-000000000142","aal":"aal2","role":"authenticated"}'
\set om    '{"sub":"d0000000-0000-4000-8000-000000000143","aal":"aal2","role":"authenticated"}'
\set ot    '{"sub":"d0000000-0000-4000-8000-000000000144","aal":"aal2","role":"authenticated"}'
\set admin '{"sub":"d0000000-0000-4000-8000-000000000145","aal":"aal2","role":"authenticated"}'

-- Cada dueño crea su gimnasio (create_gym arranca en Free).
set local role authenticated;
select set_config('request.jwt.claims', :'of', true);
select public.upsert_my_profile('Dueña F', true, 't1', 'p1');
select public.create_gym('Tap Matriz', 'tap-matriz', 'Central') as gf \gset
select set_config('request.jwt.claims', :'os1', true);
select public.upsert_my_profile('Dueño S1', true, 't1', 'p1');
select public.create_gym('Tap Equipo Free', 'tap-equipo-free', 'Central') as gs1 \gset
select set_config('request.jwt.claims', :'os2', true);
select public.upsert_my_profile('Dueño S2', true, 't1', 'p1');
select public.create_gym('Tap Equipo Estandar', 'tap-equipo-estandar', 'Central') as gs2 \gset
select set_config('request.jwt.claims', :'os3', true);
select public.upsert_my_profile('Dueño S3', true, 't1', 'p1');
select public.create_gym('Tap Equipo Max', 'tap-equipo-max', 'Central') as gs3 \gset
select set_config('request.jwt.claims', :'os4', true);
select public.upsert_my_profile('Dueño S4', true, 't1', 'p1');
select public.create_gym('Tap Equipo Tres', 'tap-equipo-tres', 'Central') as gs4 \gset
select set_config('request.jwt.claims', :'oc1', true);
select public.upsert_my_profile('Dueño C1', true, 't1', 'p1');
select public.create_gym('Tap Csv Estandar', 'tap-csv-estandar', 'Central') as gc1 \gset
select set_config('request.jwt.claims', :'oc2', true);
select public.upsert_my_profile('Dueño C2', true, 't1', 'p1');
select public.create_gym('Tap Csv Plus', 'tap-csv-plus', 'Central') as gc2 \gset
select set_config('request.jwt.claims', :'oc3', true);
select public.upsert_my_profile('Dueño C3', true, 't1', 'p1');
select public.create_gym('Tap Csv Max', 'tap-csv-max', 'Central') as gc3 \gset
select set_config('request.jwt.claims', :'om', true);
select public.upsert_my_profile('Dueño M', true, 't1', 'p1');
select public.create_gym('Tap Cien', 'tap-cien', 'Central') as gm \gset
select set_config('request.jwt.claims', :'ot', true);
select public.upsert_my_profile('Dueño T', true, 't1', 'p1');
select public.create_gym('Tap Prueba', 'tap-prueba', 'Central') as gt \gset
reset role;

update public.gym_settings set invoice_lead_days = 1 where gym_id = :'gf';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gf', 'Mensual', 'month', 1)
returning id as plan_f \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gf', :'plan_f', 30000, current_date - 30);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gf', 'Socia apto', 'manual', 'active')
returning id as mf \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gf', 'd0000000-0000-4000-8000-000000000133', 'Socio carnet', 'manual', 'active');

-- 2. Recorrido plan × función en Free: todo frena con FEATURE_NOT_IN_PLAN.
set local role authenticated;
select set_config('request.jwt.claims', :'of', true);
select throws_ok(format($$ select public.import_members_preview(%L, '[{"row":1,"display_name":"A"}]') $$, :'gf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no previsualiza importaciones');
select throws_ok(format($$ select public.import_members_commit(%L, gen_random_uuid(), '[{"row":1,"display_name":"A"}]') $$, :'gf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no importa (aunque saltee el preview)');
select throws_ok(format($$ select public.preview_price_increase(%L, array[%L]::uuid[], 10, current_date + 10, 1) $$, :'gf', :'plan_f'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no simula aumentos');
select throws_ok(format($$ select public.schedule_price_increase(%L, array[%L]::uuid[], 10, current_date + 10, 1, false) $$, :'gf', :'plan_f'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no programa aumentos');
select throws_ok(format($$ select public.set_plan_price(%L, %L, 35000, current_date + 10) $$, :'gf', :'plan_f'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: set_plan_price a futuro tampoco (era el atajo)');
select throws_ok(format($$ select public.record_medical_clearance(%L, %L, current_date, current_date + 365, null) $$, :'gf', :'mf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no carga aptos');
select throws_ok(format($$ select public.export_members(%L) $$, :'gf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no exporta socios');
select throws_ok(format($$ select public.export_payments(%L, current_date - 30, current_date) $$, :'gf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'Free: no exporta pagos');
-- Decisión del dueño (13/11): el precio actual lo cambia cualquier plan.
select lives_ok(format($$ select public.set_plan_price(%L, %L, 32000, current_date) $$, :'gf', :'plan_f'),
  'Free: cambia el precio desde hoy');
select set_config('request.jwt.claims', :'socio', true);
select is(public.get_my_member_card(:'gf') -> 'gymbros_mark', 'true'::jsonb, 'Free: el carnet lleva la marca GymBrOS');
reset role;

-- 3. El mismo gimnasio en Estándar: todo pasa.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gf';
set local role authenticated;
select set_config('request.jwt.claims', :'of', true);
select lives_ok(format($$ select public.import_members_preview(%L, '[{"row":1,"display_name":"A"}]') $$, :'gf'),
  'Estándar: previsualiza importaciones');
select lives_ok(format($$ select public.import_members_commit(%L, gen_random_uuid(), '[{"row":1,"display_name":"Importada"}]') $$, :'gf'),
  'Estándar: importa');
select lives_ok(format($$ select public.preview_price_increase(%L, array[%L]::uuid[], 10, current_date + 10, 1) $$, :'gf', :'plan_f'),
  'Estándar: simula aumentos');
select lives_ok(format($$ select public.schedule_price_increase(%L, array[%L]::uuid[], 10, current_date + 10, 1, false) $$, :'gf', :'plan_f'),
  'Estándar: programa aumentos');
select lives_ok(format($$ select public.set_plan_price(%L, %L, 40000, current_date + 20) $$, :'gf', :'plan_f'),
  'Estándar: set_plan_price a futuro');
select lives_ok(format($$ select public.record_medical_clearance(%L, %L, current_date, current_date + 365, %L) $$,
                       :'gf', :'mf', :'gf' || '/' || :'mf' || '/' || gen_random_uuid() || '.bin'),
  'Estándar: carga aptos');
select lives_ok(format($$ select public.export_members(%L) $$, :'gf'), 'Estándar: exporta socios');
select lives_ok(format($$ select public.export_payments(%L, current_date - 30, current_date) $$, :'gf'),
  'Estándar: exporta pagos');
select set_config('request.jwt.claims', :'socio', true);
select is(public.get_my_member_card(:'gf') -> 'gymbros_mark', 'false'::jsonb, 'Estándar: el carnet va sin la marca');
reset role;

-- 4. Bajar a Free no borra nada: lo cargado sigue y se puede leer; solo se frena crear.
select (select count(*) from public.medical_clearances where gym_id = :'gf') as aptos,
       (select count(*) from public.gym_plan_prices where gym_id = :'gf' and valid_from > current_date) as futuros,
       (select count(*) from public.member_imports where gym_id = :'gf') as importaciones \gset
select id as precio_futuro from public.gym_plan_prices
 where gym_id = :'gf' and valid_from = current_date + 20 \gset
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gf';
select is(
  array[(select count(*) from public.medical_clearances where gym_id = :'gf'),
        (select count(*) from public.gym_plan_prices where gym_id = :'gf' and valid_from > current_date),
        (select count(*) from public.member_imports where gym_id = :'gf')],
  array[:'aptos'::bigint, :'futuros'::bigint, :'importaciones'::bigint],
  'al bajar de plan siguen los aptos, los aumentos programados y las importaciones');
set local role authenticated;
select set_config('request.jwt.claims', :'of', true);
select lives_ok(format($$ select public.get_medical_file_path(%L, %L) $$, :'gf', :'mf'),
  'el dueño sigue abriendo el apto ya cargado');
select throws_ok(format($$ select public.record_medical_clearance(%L, %L, current_date, current_date + 365, null) $$, :'gf', :'mf'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'pero no carga uno nuevo');
select throws_ok(format($$ select public.schedule_price_increase(%L, array[%L]::uuid[], 5, current_date + 40, 1, false) $$, :'gf', :'plan_f'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'ni programa otro aumento');
select lives_ok(format($$ select public.cancel_scheduled_price(%L, %L) $$, :'gf', :'precio_futuro'),
  'cancelar un aumento ya programado sigue andando');
reset role;

-- 5. Equipo: el dueño cuenta, y también las invitaciones vigentes.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gs2';
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gs3';
set local role authenticated;
select set_config('request.jwt.claims', :'os1', true);
select lives_ok(format($$ select public.invite_staff(%L, encode(sha256('uno@tap.test'::bytea), 'hex'), 'u•••@tap.test', 'trainer') $$, :'gs1'),
  'Free: el dueño + 1 invitación pasa');
select throws_ok(format($$ select public.invite_staff(%L, encode(sha256('dos@tap.test'::bytea), 'hex'), 'd•••@tap.test', 'trainer') $$, :'gs1'),
  'P0001', 'STAFF_LIMIT_REACHED', 'Free: la segunda invitación da STAFF_LIMIT_REACHED');
select lives_ok(format($$ select public.invite_staff(%L, encode(sha256('uno@tap.test'::bytea), 'hex'), 'u•••@tap.test', 'reception') $$, :'gs1'),
  'al tope, reenviar a un email con invitación pendiente pasa');
select set_config('request.jwt.claims', :'os2', true);
select lives_ok(format($$ select public.invite_staff(%L, encode(sha256(('e' || i || '@tap.test')::bytea), 'hex'), 'e•••@tap.test', 'trainer')
                            from generate_series(1, 4) i $$, :'gs2'),
  'Estándar: 4 invitaciones pasan');
select throws_ok(format($$ select public.invite_staff(%L, encode(sha256('e5@tap.test'::bytea), 'hex'), 'e•••@tap.test', 'trainer') $$, :'gs2'),
  'P0001', 'STAFF_LIMIT_REACHED', 'Estándar: la 5.ª falla');
select set_config('request.jwt.claims', :'os3', true);
select lives_ok(format($$ select public.invite_staff(%L, encode(sha256(('m' || i || '@tap.test')::bytea), 'hex'), 'm•••@tap.test', 'trainer')
                            from generate_series(1, 16) i $$, :'gs3'),
  'Max: 16 invitaciones pasan');
reset role;
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gs4';
insert into public.gym_staff (gym_id, user_id, role) values
  (:'gs4', 'd0000000-0000-4000-8000-000000000138', 'reception'),
  (:'gs4', 'd0000000-0000-4000-8000-000000000139', 'trainer');
set local role authenticated;
select set_config('request.jwt.claims', :'os4', true);
select throws_ok(format($$ select public.choose_saas_plan(%L, 'free') $$, :'gs4'),
  'P0001', 'PLAN_TOO_SMALL', 'con 3 personas activas no puede elegir Free por su cuenta');
reset role;

-- 6. CSV por día: suma socios y pagos, por gimnasio.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gc1';
update public.gym_saas_subscriptions set plan_code = 'plus' where gym_id = :'gc2';
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gc3';
set local role authenticated;
select set_config('request.jwt.claims', :'oc1', true);
select lives_ok(format($$ select public.export_members(%L), public.export_payments(%L, current_date - 30, current_date)
                            from generate_series(1, 5) $$, :'gc1', :'gc1'),
  'Estándar: 10 exportaciones mezcladas pasan');
select throws_ok(format($$ select public.export_payments(%L, current_date - 30, current_date) $$, :'gc1'),
  'P0001', 'EXPORT_LIMIT_REACHED', 'Estándar: la 11.ª da EXPORT_LIMIT_REACHED');
select is(public.my_gym_plan(:'gc1') #> '{limits,csv_exports_today}', '{"used": 10, "max": 10}'::jsonb,
  'my_gym_plan muestra las exportaciones de hoy');
select set_config('request.jwt.claims', :'oc2', true);
select lives_ok(format($$ select public.export_members(%L) from generate_series(1, 30) $$, :'gc2'),
  'Plus: 30 pasan (las de otro gimnasio no cuentan)');
select throws_ok(format($$ select public.export_members(%L) $$, :'gc2'),
  'P0001', 'EXPORT_LIMIT_REACHED', 'Plus: la 31.ª falla');
select set_config('request.jwt.claims', :'oc3', true);
select lives_ok(format($$ select public.export_members(%L) from generate_series(1, 40) $$, :'gc3'),
  'Max: 40 pasan, sin tope comercial');
reset role;
select is(array[private.gym_exports_today(:'gc1'), private.gym_exports_today(:'gc2'), private.gym_exports_today(:'gc3')],
  array[10, 30, 40], 'cada gimnasio cuenta solo sus exportaciones');

-- 7. Socios al 100 % en un plan pago: solo se frenan las altas nuevas, sin solo lectura.
update public.saas_plans set max_active_members = 2 where code = 'estandar';
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gm';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gm', 'Uno', 'month', 1)
returning id as plan_m1 \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gm', 'Dos', 'month', 1)
returning id as plan_m2 \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gm', :'plan_m1', 10000, current_date - 30), (:'gm', :'plan_m2', 12000, current_date - 30);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gm', 'Uno', 'manual', 'active')
returning id as m1 \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gm', 'Dos', 'manual', 'active')
returning id as m2 \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gm', 'Tres', 'manual', 'active')
returning id as m3 \gset
set local role authenticated;
select set_config('request.jwt.claims', :'om', true);
select lives_ok(format($$ select public.create_membership(%L, %L, %L, current_date) $$, :'gm', :'m1', :'plan_m1'),
  'con 0 activos el alta pasa');
select lives_ok(format($$ select public.create_membership(%L, %L, %L, current_date) $$, :'gm', :'m2', :'plan_m1'),
  'con 1 activo el alta pasa (queda al 100 %)');
select throws_ok(format($$ select public.create_membership(%L, %L, %L, current_date) $$, :'gm', :'m3', :'plan_m1'),
  'P0001', 'PLAN_LIMIT_REACHED', 'al 100 % el alta de alguien nuevo da PLAN_LIMIT_REACHED');
select lives_ok(format($$ select public.create_membership(%L, %L, %L, current_date) $$, :'gm', :'m1', :'plan_m2'),
  'una segunda membresía de alguien que ya es activo pasa');
reset role;
select is(private.gym_write_block(:'gm'), null, 'al 100 % no hay solo lectura');
update public.saas_plans set max_active_members = 100 where code = 'estandar';

-- 8. Free en solo lectura por exceso igual exporta (decisión del dueño del 13/11, a confirmar).
update public.saas_plans set max_active_members = 1 where code = 'free';
update public.gym_saas_subscriptions set plan_code = 'free', over_limit_since = current_date - 7 where gym_id = :'gm';
set local role authenticated;
select set_config('request.jwt.claims', :'om', true);
select lives_ok(format($$ select public.export_members(%L) $$, :'gm'), 'Free en solo lectura por exceso exporta sus datos');
reset role;
update public.gym_saas_subscriptions set over_limit_since = null where gym_id = :'gm';
set local role authenticated;
select set_config('request.jwt.claims', :'om', true);
select throws_ok(format($$ select public.export_members(%L) $$, :'gm'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'sin la solo lectura, Free vuelve a no exportar');
reset role;
update public.saas_plans set max_active_members = 10 where code = 'free';

-- 9. Fin de la prueba: en prueba de Estándar importa; al pasar a Free, no.
update public.gym_saas_subscriptions set plan_code = 'estandar', status = 'trialing', trial_ends_on = current_date + 5
 where gym_id = :'gt';
set local role authenticated;
select set_config('request.jwt.claims', :'ot', true);
select lives_ok(format($$ select public.import_members_preview(%L, '[{"row":1,"display_name":"A"}]') $$, :'gt'),
  'en prueba de Estándar importa');
reset role;
update public.gym_saas_subscriptions set trial_ends_on = current_date - 1 where gym_id = :'gt';
select private.job_saas_lifecycle();
select is((select plan_code from public.gym_saas_subscriptions where gym_id = :'gt'), 'free', 'la prueba vencida pasa a Free');
set local role authenticated;
select set_config('request.jwt.claims', :'ot', true);
select throws_ok(format($$ select public.import_members_preview(%L, '[{"row":1,"display_name":"A"}]') $$, :'gt'),
  'P0001', 'FEATURE_NOT_IN_PLAN', 'en Free ya no importa');

-- 10. Admin → Planes: el tope de exportaciones es positivo o vacío (sin tope).
select set_config('request.jwt.claims', :'admin', true);
select throws_ok($$ select public.admin_update_saas_plan('plus', 599, 15, 1, 0, 100000, 'tope inválido') $$,
  'P0001', 'INVALID_INPUT', 'admin_update_saas_plan rechaza 0 exportaciones');
select lives_ok($$ select public.admin_update_saas_plan('plus', 599, 15, 1, 25, 100000, 'ajuste de prueba') $$,
  'admin_update_saas_plan guarda el tope de exportaciones');
reset role;
select is((select max_csv_exports_per_day from public.saas_plans where code = 'plus'), 25, 'queda guardado');

-- 11. Bajar de plan con invitaciones pendientes: al aceptar se vuelve a mirar el tope del plan nuevo.
-- gs2 (Estándar, el dueño + 4 invitaciones vigentes) pasa a Free (2): entra uno; el siguiente, no.
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gs2';
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000146', 'acepta1@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000147', 'acepta2@tap.test', now(), 'authenticated', 'authenticated');
insert into public.gym_staff_invites (gym_id, role, email_sha256, email_hint, token_sha256, expires_at, created_by)
select :'gs2', 'trainer', private.sha256_hex(e), 'a•••@tap.test', private.sha256_hex(t), now() + interval '7 days',
       'd0000000-0000-4000-8000-000000000135'
  from (values ('acepta1@tap.test', repeat('a', 40)), ('acepta2@tap.test', repeat('b', 40))) x(e, t);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000146","aal":"aal2","role":"authenticated"}', true);
select public.upsert_my_profile('Acepta Uno', true, 't1', 'p1');
select lives_ok($$ select public.accept_staff_invite(repeat('a', 40)) $$, 'en Free, el dueño + 1 que acepta pasa');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000147","aal":"aal2","role":"authenticated"}', true);
select public.upsert_my_profile('Acepta Dos', true, 't1', 'p1');
select throws_ok($$ select public.accept_staff_invite(repeat('b', 40)) $$,
  'P0001', 'STAFF_INVITE_OVER_LIMIT', 'una invitación de antes de bajar de plan no pasa el tope de Free');
reset role;

select * from finish();
rollback;
