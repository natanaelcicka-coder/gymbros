-- D13 (20261213040001): los textos libres del staff llegan cifrados por el servidor. Cada RPC rechaza el texto
-- en claro (y un cifrado más largo que el tope), guarda el cifrado tal cual y la auditoría lleva el mismo.
-- Pagos, anulaciones y auditoría siguen inmutables: solo la secret key (service_role) cambia ese texto, y solo
-- hacia otro cifrado.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(23);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000721', 'cifrado-duena@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000722', 'cifrado-admin@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000722', 'superadmin');

\set duena '{"sub":"d0000000-0000-4000-8000-000000000721","aal":"aal2","role":"authenticated"}'
-- El acceso de emergencia también pide un código del autenticador de menos de 5 minutos (20261213050003).
select json_build_object('sub', 'd0000000-0000-4000-8000-000000000722', 'aal', 'aal2', 'role', 'authenticated',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text as admin \gset
\set plano 'se cobró dos veces el mismo mes'
\set sobre 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Cifrado', true, 't1', 'p1');
select public.create_gym('Tap Cifrado', 'tap-cifrado', 'Central') as gym \gset
reset role;

insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 30000, current_date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Socio Cifrado', 'manual', 'active')
returning id as member \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Para Archivar', 'manual', 'active')
returning id as archivar \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.create_membership(:'gym', :'member', :'plan', current_date - 40) as ms \gset
select public.register_payment(:'gym', :'member', 30000, 'cash', now(), gen_random_uuid()) as pago \gset

-- En claro, cada RPC dice INVALID_INPUT.
select throws_ok(format('select public.void_payment(%L, %L, %L)', :'gym', :'pago', :'plano'),
  'P0001', 'INVALID_INPUT', 'anular un pago con el motivo en claro');
select throws_ok(format('select public.void_invoice(%L, gen_random_uuid(), %L)', :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'anular una cuota con el motivo en claro');
select throws_ok(format('select public.cancel_membership(%L, %L, current_date + 1, %L)', :'gym', :'ms', :'plano'),
  'P0001', 'INVALID_INPUT', 'dar de baja con el motivo en claro');
select throws_ok(format('select public.archive_gym_member(%L, %L, %L)', :'gym', :'archivar', :'plano'),
  'P0001', 'INVALID_INPUT', 'archivar con el motivo en claro');
select throws_ok(format($$ select public.register_payment(%L, %L, 100, 'cash', now(), gen_random_uuid(), null, %L) $$,
                        :'gym', :'member', :'plano'),
  'P0001', 'INVALID_INPUT', 'cobrar con la nota en claro');
select throws_ok(format('select public.void_payment(%L, %L, %L)', :'gym', :'pago', 'v1:texto que solo empieza parecido'),
  'P0001', 'INVALID_INPUT', 'empezar con v1: no alcanza');
select throws_ok(format('select public.void_payment(%L, %L, %L)', :'gym', :'pago',
                        'v1:k1:AAAAAAAAAAAAAAAA:' || repeat('A', 2000) || ':AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'INVALID_INPUT', 'un cifrado más largo que el tope tampoco');

-- Cifrado: se guarda tal cual y la auditoría lleva el mismo.
select lives_ok(format('select public.void_payment(%L, %L, %L)', :'gym', :'pago', :'sobre'), 'con el motivo cifrado anula');
select lives_ok(format('select public.archive_gym_member(%L, %L, %L)', :'gym', :'archivar', :'sobre'), 'y archiva');
reset role;
select is((select reason from public.payment_voids where payment_id = :'pago'), :'sobre', 'la anulación guarda el cifrado');
select is((select reason from public.audit_logs where action = 'payment.void' and target_id = :'pago'), :'sobre',
  'la auditoría de la anulación también');
select is((select reason from public.audit_logs where action = 'member.archive' and target_id = :'archivar'), :'sobre',
  'y la del archivo de la ficha');

-- Admin: el motivo del acceso y la nota del código.
set local role authenticated;
select set_config('request.jwt.claims', :'admin', true);
select throws_ok(format($$ select public.admin_open_access_grant(%L, null, 'contact', %L, 10) $$, :'gym', :'plano'),
  'P0001', 'INVALID_INPUT', 'abrir un acceso con el motivo en claro');
select throws_ok(format($$ select public.admin_create_promo_code('TAP-D13', 'percent_off', null, null, 10, 1, null, null, %L) $$, :'plano'),
  'P0001', 'INVALID_INPUT', 'crear un código con la nota en claro');
select public.admin_open_access_grant(:'gym', null, 'contact', :'sobre', 10) as acceso \gset
reset role;
select is((select reason from public.admin_access_grants where id = :'acceso'), :'sobre', 'el acceso guarda el cifrado');
select is((select count(*)::int from public.notifications
            where template = 'support_access.v1' and payload ->> 'reason' is distinct from :'sobre'
              and gym_id = :'gym'), 0, 'el aviso a la dueña lleva el cifrado, no el texto');

-- Inmutables: la secret key recifra; nada más cambia.
insert into public.audit_logs (actor_kind, action, gym_id, reason)
values ('platform', 'gym.suspend', :'gym', 'Falta de pago confirmada') returning id as otra_auditoria \gset
set local role service_role;
select throws_like(format('update public.audit_logs set reason = %L where id = %L', :'sobre', :'otra_auditoria'),
  '%IMMUTABLE_ROW%', 'el motivo de otra acción de la auditoría no cambia, ni con la secret key');
select lives_ok(format('update public.payment_voids set reason = %L where payment_id = %L',
                       'v1:k2:BBBBBBBBBBBBBBBB:bW90aXZv:BBBBBBBBBBBBBBBBBBBBBB', :'pago'),
  'la herramienta de llaves recifra el motivo de una anulación');
select throws_like(format('update public.payment_voids set reason = %L where payment_id = %L', :'plano', :'pago'),
  '%IMMUTABLE_ROW%', 'pero no vuelve a poner texto en claro');
select throws_like(format('update public.payments set amount = 1 where id = %L', :'pago'),
  '%IMMUTABLE_ROW%', 'el pago sigue inmutable');
select throws_like(format('update public.payments set notes = %L where id = %L', :'sobre', :'pago'),
  '%IMMUTABLE_ROW%', 'ni se le agrega una nota que no tenía');
select throws_like(format('delete from public.audit_logs where target_id = %L', :'pago'),
  '%IMMUTABLE_ROW%', 'la auditoría no se borra');
reset role;
select throws_like(format('update public.payment_voids set reason = %L where payment_id = %L', :'sobre', :'pago'),
  '%IMMUTABLE_ROW%', 'sin la secret key, tampoco se recifra');

select * from finish();
rollback;
