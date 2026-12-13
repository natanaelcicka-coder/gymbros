-- D13 (20261213070001): los motivos que faltaban llegan cifrados como los de 20261213040001. Desvincular, número
-- de socio y ajuste de cuota (panel); plan, prueba, precio, beta, estado, factura SaaS y opción de votos (Admin).
-- Cada RPC rechaza el texto en claro, guarda el cifrado tal cual y la auditoría lleva el mismo. Ajustes e
-- historial de estados siguen inmutables salvo el recifrado con la secret key; la purga anual de la auditoría sigue.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(32);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000781', 'motivos-duena@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000782', 'motivos-admin@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000783', 'motivos-socio@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000782', 'superadmin');

\set duena '{"sub":"d0000000-0000-4000-8000-000000000781","aal":"aal2","role":"authenticated"}'
\set plano 'se lo dejamos más barato por la mudanza'
\set sobre 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'
\set otro 'v1:k2:BBBBBBBBBBBBBBBB:bW90aXZv:BBBBBBBBBBBBBBBBBBBBBB'
-- La Admin, con el código del autenticador recién verificado (assert_recent_totp).
select json_build_object('sub', 'd0000000-0000-4000-8000-000000000782', 'aal', 'aal2', 'role', 'authenticated',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text
  as admin \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Motivos', true, 't1', 'p1');
select public.create_gym('Tap Motivos', 'tap-motivos', 'Central') as gym \gset
reset role;

insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 30000, current_date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Socio Motivos', 'manual', 'active')
returning id as member \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym', 'd0000000-0000-4000-8000-000000000783', 'Socia Vinculada', 'invite', 'active')
returning id as vinculada \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.create_membership(:'gym', :'member', :'plan', current_date - 10) as ms \gset
select id as cuota from public.invoices where membership_id = :'ms' order by period_start limit 1 \gset

-- 1. Panel: en claro, INVALID_INPUT.
select throws_ok(format($$ select public.add_invoice_adjustment(%L, %L, 'discount', -100, %L) $$, :'gym', :'cuota', :'plano'),
  'P0001', 'INVALID_INPUT', 'ajustar una cuota con el motivo en claro');
select throws_ok(format('select public.set_member_number(%L, %L, 500, %L)', :'gym', :'member', :'plano'),
  'P0001', 'INVALID_INPUT', 'cambiar el número de socio con el motivo en claro');
select throws_ok(format('select public.unlink_gym_member(%L, %L, %L)', :'gym', :'vinculada', :'plano'),
  'P0001', 'INVALID_INPUT', 'desvincular con el motivo en claro');
select throws_ok(format($$ select public.add_invoice_adjustment(%L, %L, 'discount', -100, %L) $$, :'gym', :'cuota',
                        'v1:k1:AAAAAAAAAAAAAAAA:' || repeat('A', 2000) || ':AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'INVALID_INPUT', 'un cifrado más largo que el tope tampoco');

-- 2. Cifrado: se guarda tal cual.
select lives_ok(format($$ select public.add_invoice_adjustment(%L, %L, 'discount', -100, %L) $$, :'gym', :'cuota', :'sobre'),
  'con el motivo cifrado ajusta la cuota');
select lives_ok(format('select public.set_member_number(%L, %L, 500, %L)', :'gym', :'member', :'sobre'),
  'cambia el número');
select lives_ok(format('select public.unlink_gym_member(%L, %L, %L)', :'gym', :'vinculada', :'sobre'),
  'y desvincula');
reset role;
select id as ajuste from public.invoice_adjustments where invoice_id = :'cuota' and created_by is not null \gset
select is((select reason from public.invoice_adjustments where id = :'ajuste'), :'sobre', 'el ajuste guarda el cifrado');
select is((select reason from public.audit_logs where action = 'member.number' and target_id = :'member'), :'sobre',
  'la auditoría del número de socio también');
select is((select reason from public.audit_logs where action = 'member.unlink' and target_id = :'vinculada'), :'sobre',
  'y la de desvincular');

-- 3. Admin: en claro, INVALID_INPUT; cifrado, se guarda tal cual.
set local role authenticated;
select set_config('request.jwt.claims', :'admin', true);
select throws_ok(format($$ select public.admin_change_gym_plan(%L, 'plus', %L) $$, :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'cambiar el plan con el motivo en claro');
select throws_ok(format('select public.admin_extend_trial(%L, current_date + 5, %L)', :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'extender la prueba con el motivo en claro');
select throws_ok(format('select public.admin_set_price_override(%L, 1000, %L)', :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'fijar un precio especial con el motivo en claro');
select throws_ok(format('select public.admin_set_early_access(%L, true, %L)', :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'sumar al grupo beta con el motivo en claro');
select throws_ok(format($$ select public.admin_set_gym_status(%L, 'suspended', %L) $$, :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'cambiar el estado con el motivo en claro');
select throws_ok(format('select public.admin_void_saas_invoice(gen_random_uuid(), %L)', :'plano'),
  'P0001', 'INVALID_INPUT', 'anular una factura SaaS con el motivo en claro');
select throws_ok(format($$ select public.admin_save_roadmap_option(null, 'Opción motivos', null, false, %L) $$, :'plano'),
  'P0001', 'INVALID_INPUT', 'guardar una opción de votos con el motivo en claro');
select lives_ok(format($$ select public.admin_change_gym_plan(%L, 'plus', %L) $$, :'gym', :'sobre'),
  'con el motivo cifrado cambia el plan');
select lives_ok(format($$ select public.admin_save_roadmap_option(null, 'Opción motivos', null, false, %L) $$, :'sobre'),
  'guarda la opción de votos');
select lives_ok(format($$ select public.admin_set_gym_status(%L, 'suspended', %L) $$, :'gym', :'sobre'),
  'y suspende el gimnasio');
reset role;
select is((select reason from public.audit_logs where action = 'admin.gym_plan' and gym_id = :'gym'), :'sobre',
  'la auditoría del cambio de plan guarda el cifrado');
select is((select reason from public.gym_status_events where gym_id = :'gym'), :'sobre',
  'el historial de estados también');
select is((select count(*)::int from public.audit_logs
            where action in ('member.unlink', 'member.number', 'admin.gym_plan', 'admin.gym_trial', 'admin.gym_price',
                             'admin.early_access', 'admin.gym_status', 'admin.saas_invoice_void', 'admin.roadmap_option')
              and reason is not null and not private.is_staff_text(reason, 500)), 0,
  'ninguna auditoría de estos motivos queda en claro');

-- 4. Inmutables: la secret key recifra; nada más cambia.
insert into public.audit_logs (actor_kind, action, gym_id, reason)
values ('platform', 'gym.suspend', :'gym', 'Falta de pago confirmada') returning id as otra_auditoria \gset
insert into public.audit_logs (occurred_at, actor_kind, action, reason)
values (now() - interval '2 years', 'platform', 'admin.gym_status', :'sobre') returning id as vieja \gset
set local role service_role;
select lives_ok(format('update public.invoice_adjustments set reason = %L where id = %L', :'otro', :'ajuste'),
  'la herramienta de llaves recifra el motivo de un ajuste');
select throws_like(format('update public.invoice_adjustments set reason = %L where id = %L', :'plano', :'ajuste'),
  '%IMMUTABLE_ROW%', 'pero no vuelve a poner texto en claro');
select throws_like(format('update public.invoice_adjustments set amount = -1 where id = %L', :'ajuste'),
  '%IMMUTABLE_ROW%', 'el monto del ajuste sigue inmutable');
select lives_ok(format($$ update public.audit_logs set reason = %L where action = 'member.number' and target_id = %L $$,
                       :'otro', :'member'),
  'recifra la auditoría de una acción nueva de la lista');
select lives_ok(format('update public.gym_status_events set reason = %L where gym_id = %L', :'otro', :'gym'),
  'y el historial de estados');
select throws_like(format('delete from public.gym_status_events where gym_id = %L', :'gym'),
  '%IMMUTABLE_ROW%', 'el historial de estados no se borra');
select throws_like(format('update public.audit_logs set reason = %L where id = %L', :'sobre', :'otra_auditoria'),
  '%IMMUTABLE_ROW%', 'el motivo de una acción fuera de la lista no cambia, ni con la secret key');
reset role;
select throws_like(format('update public.invoice_adjustments set reason = %L where id = %L', :'sobre', :'ajuste'),
  '%IMMUTABLE_ROW%', 'sin la secret key, tampoco se recifra');
-- La purga anual (20261213050001) sigue: con la marca, lo de más de un año se borra.
select set_config('gymbros.purge_audit_logs', 'on', true);
select lives_ok(format('delete from public.audit_logs where id = %L', :'vieja'), 'la purga borra auditoría de más de un año');
select set_config('gymbros.purge_audit_logs', 'off', true);

select * from finish();
rollback;
