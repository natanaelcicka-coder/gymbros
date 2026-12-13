-- Cadenas y franquicias (20261203000001): acceso cruzado entre cadenas, plata solo si se comparte y nunca al
-- supervisor, acceso por sede, Free afuera, solo lectura sin Max, un gimnasio en una sola cadena, un solo titular,
-- transferencias (con App queda pendiente; sin App, declarada por el staff) sin deudas, y la Admin sin plata.
-- Revisión: el titular que deja de ser dueño de su gimnasio pierde la cadena y otro dueño la cierra; el pase no revela
-- si alguien ya es socio del destino; archivar cancela el pase; los totales no se cortan; un pase no es un alta.
-- Auditoría 3 (#12): un gimnasio suspendido o cerrado frena su cadena, sus links personales y los pases que salen de él.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(114);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('d0000000-0000-4000-8000-000000000' || n)::uuid, 'cad-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(311, 322) n;
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000319', 'superadmin');

\set holder '{"sub":"d0000000-0000-4000-8000-000000000311","aal":"aal2","role":"authenticated"}'
\set ownerB '{"sub":"d0000000-0000-4000-8000-000000000312","aal":"aal2","role":"authenticated"}'
\set ownerF '{"sub":"d0000000-0000-4000-8000-000000000313","aal":"aal2","role":"authenticated"}'
\set sup    '{"sub":"d0000000-0000-4000-8000-000000000314","aal":"aal2","role":"authenticated"}'
\set sup1   '{"sub":"d0000000-0000-4000-8000-000000000314","aal":"aal1","role":"authenticated"}'
\set owO    '{"sub":"d0000000-0000-4000-8000-000000000315","aal":"aal2","role":"authenticated"}'
\set rec    '{"sub":"d0000000-0000-4000-8000-000000000316","aal":"aal2","role":"authenticated"}'
\set holdX  '{"sub":"d0000000-0000-4000-8000-000000000317","aal":"aal2","role":"authenticated"}'
\set socio  '{"sub":"d0000000-0000-4000-8000-000000000318","aal":"aal1","role":"authenticated"}'
\set admin  '{"sub":"d0000000-0000-4000-8000-000000000319","aal":"aal2","role":"authenticated"}'
\set ownA2  '{"sub":"d0000000-0000-4000-8000-000000000320","aal":"aal2","role":"authenticated"}'
\set doble  '{"sub":"d0000000-0000-4000-8000-000000000321","aal":"aal1","role":"authenticated"}'
\set huerf  '{"sub":"d0000000-0000-4000-8000-000000000322","aal":"aal1","role":"authenticated"}'

-- Gimnasios: A1 (Max, del titular), A2 (Estándar, también del titular), B (Plus, de otro dueño), F (Free), X (Max, otra cadena).
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.upsert_my_profile('Titular A', true, 't1', 'p1');
select public.create_gym('Tap Cadena A1', 'tap-cad-a1', 'Central') as a1 \gset
select set_config('request.jwt.claims', :'ownA2', true);
select public.upsert_my_profile('Socio A2', true, 't1', 'p1');
select public.create_gym('Tap Cadena A2', 'tap-cad-a2', 'Central') as a2 \gset
select set_config('request.jwt.claims', :'ownerB', true);
select public.upsert_my_profile('Franquiciado B', true, 't1', 'p1');
select public.create_gym('Tap Cadena B', 'tap-cad-b', 'Central') as b \gset
select set_config('request.jwt.claims', :'ownerF', true);
select public.upsert_my_profile('Dueño F', true, 't1', 'p1');
select public.create_gym('Tap Cadena F', 'tap-cad-f', 'Central') as f \gset
select set_config('request.jwt.claims', :'holdX', true);
select public.upsert_my_profile('Titular X', true, 't1', 'p1');
select public.create_gym('Tap Cadena X', 'tap-cad-x', 'Central') as x \gset
select set_config('request.jwt.claims', :'sup', true);
select public.upsert_my_profile('Supervisora', true, 't1', 'p1');
select set_config('request.jwt.claims', :'owO', true);
select public.upsert_my_profile('Dueño de zona', true, 't1', 'p1');
select set_config('request.jwt.claims', :'rec', true);
select public.upsert_my_profile('Recepción A1', true, 't1', 'p1');
reset role;

update public.gym_saas_subscriptions set plan_code = 'max' where gym_id in (:'a1', :'x');
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'a2';
update public.gym_saas_subscriptions set plan_code = 'plus' where gym_id = :'b';
insert into public.gym_staff (gym_id, user_id, role) values
  (:'a2', 'd0000000-0000-4000-8000-000000000311', 'owner'),
  (:'a1', 'd0000000-0000-4000-8000-000000000316', 'reception');
select private.sha256_hex('cad-314@tap.test') as sha314 \gset
select private.sha256_hex('cad-315@tap.test') as sha315 \gset
select private.sha256_hex('cad-otro@tap.test') as sha_otro \gset

-- Socios y cobros. M (318) tiene App, teléfono y una cuota impaga en A1.
insert into public.gym_members (gym_id, display_name, source, user_id, phone_encrypted, phone_hmac, phone_hint) values
  (:'a1', 'Socia App', 'manual', 'd0000000-0000-4000-8000-000000000318', 'v1:k:n:c:t', repeat('a', 64), '1234');
insert into public.gym_members (gym_id, display_name, source, phone_encrypted, phone_hmac, phone_hint) values
  (:'a1', 'Sin App Repetido', 'manual', 'v1:k:n:c:u', repeat('b', 64), '5678'),
  (:'a2', 'Ya en A2', 'manual', 'v1:k:n:c:v', repeat('b', 64), '5678'),
  (:'a1', 'Sin App', 'manual', 'v1:k:n:c:w', repeat('c', 64), '9012');
insert into public.gym_members (gym_id, display_name, source, user_id) values
  (:'a1', 'Doble', 'manual', 'd0000000-0000-4000-8000-000000000321'),
  (:'b', 'Doble', 'manual', 'd0000000-0000-4000-8000-000000000321'),
  (:'a1', 'Pagador A1', 'manual', null), (:'a2', 'Pagador A2', 'manual', null), (:'b', 'Pagador B', 'manual', null),
  (:'a1', 'Huérfano', 'manual', 'd0000000-0000-4000-8000-000000000322');
select id as m_app from public.gym_members where gym_id = :'a1' and display_name = 'Socia App' \gset
select id as m_dup from public.gym_members where gym_id = :'a1' and display_name = 'Sin App Repetido' \gset
select id as m_noapp from public.gym_members where gym_id = :'a1' and display_name = 'Sin App' \gset
select id as m_doble from public.gym_members where gym_id = :'a1' and display_name = 'Doble' \gset
select id as m_doble_b from public.gym_members where gym_id = :'b' and display_name = 'Doble' \gset
select id as m_orph from public.gym_members where gym_id = :'a1' and display_name = 'Huérfano' \gset

insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'a1', 'Mensual', 'month', 1);
select id as plan_a1 from public.gym_plans where gym_id = :'a1' \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'a1', :'plan_a1', 20000, current_date - 30);
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.create_membership(:'a1', :'m_app', :'plan_a1', current_date);
reset role;
-- El plan terminó, la cuota quedó impaga: esa deuda no viaja.
update public.memberships set status = 'ended', ended_at = now() where gym_member_id = :'m_app';

insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key)
select m.gym_id, m.id, v.amount, 'ARS', 'cash', now() - interval '1 hour', 'd0000000-0000-4000-8000-000000000311', gen_random_uuid()
  from public.gym_members m
  join (values ('Pagador A1', 10000.00), ('Pagador A2', 2500.50), ('Pagador B', 7000.00)) v(name, amount) on v.name = m.display_name;

-- 1. Crear la cadena: solo el dueño, con Max, y un gimnasio no puede estar en dos.
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.create_chain(%L, %L)', :'a2', 'Iron'), 'P0001', 'FEATURE_NOT_IN_PLAN',
  'sin Max no se crea una cadena');
select public.create_chain(:'a1', 'Iron Fit') as chain_a \gset
select throws_ok(format('select public.create_chain(%L, %L)', :'a1', 'Otra'), 'P0001', 'GYM_IN_OTHER_CHAIN',
  'el gimnasio ya está en una cadena');
select set_config('request.jwt.claims', :'rec', true);
select throws_ok(format('select public.create_chain(%L, %L)', :'a1', 'Rec'), 'P0001', 'FORBIDDEN',
  'la recepción no crea cadenas');
select set_config('request.jwt.claims', :'holder', true);
select is(public.my_chains() -> 0 ->> 'role', 'holder', 'quien la crea queda como titular');

-- 2. Gimnasios propios entran directo; los ajenos, por invitación aceptada. Free no entra.
select lives_ok(format('select public.add_own_gym_to_chain(%L, %L)', :'chain_a', :'a2'), 'suma un gimnasio propio');
select throws_ok(format('select public.add_own_gym_to_chain(%L, %L)', :'chain_a', :'b'), 'P0001', 'FORBIDDEN',
  'un gimnasio ajeno no entra directo');
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain_a', '@tap-cad-f'), 'P0001', 'INVITE_NOT_POSSIBLE',
  'un gimnasio Free no puede entrar');
select public.invite_gym_to_chain(:'chain_a', '@TAP-CAD-B') ->> 'invite_id' as inv_b \gset
select is(public.invite_gym_to_chain(:'chain_a', 'tap-cad-b') ->> 'invite_id', :'inv_b', 'reinvitar devuelve la misma');
select public.invite_gym_to_chain(:'chain_a', 'tap-cad-x') ->> 'invite_id' as inv_x \gset
select lives_ok(format('select public.cancel_chain_gym_invite(%L)', :'inv_x'), 'el titular anula una invitación a un gimnasio');
select throws_ok(format('select public.cancel_chain_gym_invite(%L)', :'inv_x'), 'P0001', 'NOT_FOUND',
  'una invitación anulada no se anula dos veces');
select set_config('request.jwt.claims', :'ownerF', true);
select throws_ok(format('select public.add_own_gym_to_chain(%L, %L)', :'chain_a', :'f'), 'P0001', 'FORBIDDEN',
  'sin rol en la cadena no se suma nada');
select throws_ok(format('select public.cancel_chain_gym_invite(%L)', :'inv_b'), 'P0001', 'FORBIDDEN',
  'ni se anula una invitación');
reset role;
select is((select count(*)::int from public.notifications n
            where n.user_id = 'd0000000-0000-4000-8000-000000000312' and n.template = 'chain_gym_invite.v1' and n.gym_id = :'b'),
  1, 'el dueño del gimnasio invitado recibe un aviso, uno solo aunque lo reinviten');
set local role authenticated;

select set_config('request.jwt.claims', :'holdX', true);
select public.create_chain(:'x', 'Cadena X') as chain_x \gset
select throws_ok(format('select public.resolve_chain_gym_invite(%L, true, %L)', :'inv_b', 'members'), 'P0001', 'FORBIDDEN',
  'solo el dueño del gimnasio invitado responde');
select public.invite_gym_to_chain(:'chain_x', 'tap-cad-b') ->> 'invite_id' as inv_bx \gset

select set_config('request.jwt.claims', :'ownerB', true);
select is(jsonb_array_length(public.my_chain_gym_invites(:'b')), 2, 'el dueño de B ve sus dos invitaciones');
select throws_ok(format('select public.resolve_chain_gym_invite(%L, true, null)', :'inv_b'), 'P0001', 'INVALID_INPUT',
  'aceptar exige elegir qué comparte');
select lives_ok(format('select public.resolve_chain_gym_invite(%L, true, %L)', :'inv_b', 'members'), 'B entra compartiendo solo socios');
select is(public.my_gym_chain(:'b') ->> 'share_level', 'members', 'B ve en qué cadena está y qué comparte');
select is(jsonb_array_length(public.my_chain_gym_invites(:'b')), 0, 'la otra invitación se cae al entrar');
select throws_ok(format('select public.resolve_chain_gym_invite(%L, true, %L)', :'inv_bx', 'members'), 'P0001', 'NOT_FOUND',
  'y ya no se puede aceptar');
select set_config('request.jwt.claims', :'holdX', true);
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain_x', 'tap-cad-b'), 'P0001', 'INVITE_NOT_POSSIBLE',
  'un gimnasio en una sola cadena');
reset role;
select throws_ok(format($$ insert into public.chain_gyms (chain_id, gym_id, share_level, added_by)
                          values (%L, %L, 'members', 'd0000000-0000-4000-8000-000000000317') $$, :'chain_x', :'b'),
  '23505', null, 'la base tampoco deja un gimnasio en dos cadenas');
select throws_ok(format($$ insert into public.chain_staff (chain_id, user_id, role)
                          values (%L, 'd0000000-0000-4000-8000-000000000314', 'holder') $$, :'chain_a'),
  '23505', null, 'un solo titular por cadena');

-- 3. Gente de la cadena: solo el titular invita; el email tiene que coincidir.
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.invite_chain_staff(:'chain_a', :'sha314', 'c***@tap.test', 'supervisor', true, null) as tok_sup \gset
select throws_ok(format('select public.invite_chain_staff(%L, %L, %L, %L, false, %L::uuid[])', :'chain_a', :'sha315', 'c***@tap.test', 'owner', array[:'x']),
  'P0001', 'INVALID_INPUT', 'el acceso por sede solo puede nombrar gimnasios de la cadena');
select public.invite_chain_staff(:'chain_a', :'sha315', 'c***@tap.test', 'owner', false, array[:'a1']::uuid[]) as tok_own \gset
select public.invite_chain_staff(:'chain_a', :'sha_otro', 'c***@tap.test', 'supervisor', true, null) as tok_otro \gset
reset role;
select id as inv_otro from public.chain_staff_invites where email_sha256 = :'sha_otro' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'rec', true);
select throws_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_own'), 'P0001', 'EMAIL_MISMATCH',
  'la invitación es para otro email');
select set_config('request.jwt.claims', :'sup', true);
select lives_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_sup'), 'la supervisora acepta');
select throws_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_sup'), 'P0001', 'TOKEN_INVALID', 'el link es de un solo uso');
select set_config('request.jwt.claims', :'owO', true);
select lives_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_own'), 'el dueño de zona acepta');
select throws_ok(format('select public.invite_chain_staff(%L, %L, %L, %L, true, null)', :'chain_a', :'sha314', 'c***@tap.test', 'owner'),
  'P0001', 'FORBIDDEN', 'un dueño de la cadena no administra gente');
select throws_ok(format('select public.revoke_chain_staff_invite(%L)', :'inv_otro'), 'P0001', 'FORBIDDEN',
  'ni anula invitaciones');
select set_config('request.jwt.claims', :'holder', true);
select lives_ok(format('select public.revoke_chain_staff_invite(%L)', :'inv_otro'), 'el titular anula una invitación');
select is((select count(*)::int from jsonb_array_elements(public.get_chain(:'chain_a') -> 'staff_invites') i
            where i ->> 'invite_id' = :'inv_otro'), 0, 'y deja de figurar como pendiente');
select set_config('request.jwt.claims', :'ownerB', true);
select throws_ok(format('select public.get_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN',
  'ser dueño de un gimnasio de la cadena no da acceso a la cadena');

-- 4. Acceso cruzado y por sede.
select set_config('request.jwt.claims', :'holdX', true);
select throws_ok(format('select public.get_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN', 'el titular de X no ve la cadena A');
select throws_ok(format($$ select public.chain_report(%L, current_date - 1, current_date + 1) $$, :'chain_a'), 'P0001', 'FORBIDDEN',
  'ni su consolidado');
select is((select count(*)::int from public.chains), 0, 'las tablas no se leen directo');
select set_config('request.jwt.claims', :'holder', true);
select is(jsonb_array_length(public.get_chain(:'chain_a') -> 'gyms'), 3, 'el titular ve los tres gimnasios');
select is(jsonb_array_length(public.get_chain(:'chain_a') -> 'staff'), 3, 'y a la gente de la cadena');
select set_config('request.jwt.claims', :'owO', true);
select is(jsonb_array_length(public.get_chain(:'chain_a') -> 'gyms'), 1, 'con acceso a 1 gimnasio ve solo 1');
select is(public.get_chain(:'chain_a') -> 'staff', 'null'::jsonb, 'y no ve la gente');
select is(jsonb_array_length(public.chain_report(:'chain_a', current_date - 1, current_date + 1) -> 'gyms'), 1,
  'su consolidado tiene solo ese gimnasio');

-- 5. La plata: solo de quien la comparte y nunca al supervisor. Los totales los suma Postgres.
select set_config('request.jwt.claims', :'holder', true);
select public.chain_report(:'chain_a', current_date - 1, current_date + 1) as rep \gset
select is((select e ->> 'collected' from jsonb_array_elements(:'rep'::jsonb -> 'gyms') e where e ->> 'gym_id' = :'a1'), '10000.00',
  'A1 comparte lo cobrado');
select is((select e -> 'collected' from jsonb_array_elements(:'rep'::jsonb -> 'gyms') e where e ->> 'gym_id' = :'b'), 'null'::jsonb,
  'B comparte solo socios: sin plata');
select is((select (e ->> 'money_shared')::boolean from jsonb_array_elements(:'rep'::jsonb -> 'gyms') e where e ->> 'gym_id' = :'b'), false,
  'y lo dice con money_shared');
select is(:'rep'::jsonb -> 'totals' ->> 'collected', '12500.50', 'el total suma solo los que comparten');
select is((:'rep'::jsonb -> 'totals' ->> 'money_gym_count')::int, 2, 'y dice cuántos son');
select (:'rep'::jsonb -> 'totals' ->> 'new_members')::int as new_before \gset
select throws_ok(format($$ select public.chain_report(%L, current_date - 400, current_date) $$, :'chain_a'), 'P0001', 'INVALID_INPUT',
  'el período tiene un máximo de 366 días');
select set_config('request.jwt.claims', :'sup', true);
select public.chain_report(:'chain_a', current_date - 1, current_date + 1) as rep_sup \gset
select is((select count(*)::int from jsonb_array_elements(:'rep_sup'::jsonb -> 'gyms') e
            where e -> 'collected' <> 'null'::jsonb or e -> 'pending_total' <> 'null'::jsonb or e -> 'collected_by_method' <> 'null'::jsonb),
  0, 'la supervisora no recibe plata de ningún gimnasio');
select is(:'rep_sup'::jsonb -> 'totals' -> 'collected', 'null'::jsonb, 'ni en los totales');
select is((:'rep_sup'::jsonb -> 'totals' ->> 'gym_count')::int, 3, 'pero ve los números de socios de los tres');
select set_config('request.jwt.claims', :'ownerB', true);
select lives_ok(format('select public.set_chain_share_level(%L, %L)', :'b', 'members_money'), 'B pasa a compartir cobros');
select set_config('request.jwt.claims', :'holder', true);
select is(public.chain_report(:'chain_a', current_date - 1, current_date + 1) -> 'totals' ->> 'collected', '19500.50',
  'y ahora su plata entra en el total');

-- 6. Transferencias.
select set_config('request.jwt.claims', :'rec', true);
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, false)', :'a1', :'m_app', :'a2'), 'P0001', 'FORBIDDEN',
  'la recepción sin rol en la cadena no transfiere');
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, false)', :'a1', :'m_app', :'x'), 'P0001', 'NOT_SAME_CHAIN',
  'solo entre gimnasios de la misma cadena');
select public.request_member_transfer(:'a1', :'m_app', :'a2', false) as tr \gset
select is(:'tr'::jsonb ->> 'status', 'pending', 'con App queda pendiente');
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, false)', :'a1', :'m_app', :'a2'), 'P0001', 'ALREADY_EXISTS',
  'una transferencia pendiente por socio');
reset role;
select ok(exists (select 1 from public.notifications n where n.user_id = 'd0000000-0000-4000-8000-000000000318'
                   and n.template = 'member_transfer.v1'), 'el socio recibe un aviso en la App');
select is((select string_agg(d.channel, ',') from public.notification_deliveries d
            where d.user_id = 'd0000000-0000-4000-8000-000000000318' and d.template = 'member_transfer.v1'),
  'push', 'y un push, sin email');
select is((select count(*)::int from public.gym_members where gym_id = :'a2' and user_id = 'd0000000-0000-4000-8000-000000000318'), 0,
  'mientras no acepta, no está en el destino');

set local role authenticated;
select set_config('request.jwt.claims', :'rec', true);
select throws_ok(format('select public.resolve_member_transfer(%L, true)', :'tr'::jsonb ->> 'transfer_id'), 'P0001', 'NOT_FOUND',
  'solo el socio la responde');
select set_config('request.jwt.claims', :'socio', true);
select is(public.my_member_transfers() -> 0 ->> 'to_gym_name', 'Tap Cadena A2', 'el socio ve a dónde lo pasan');
select is(public.resolve_member_transfer((:'tr'::jsonb ->> 'transfer_id')::uuid, true) ->> 'status', 'completed', 'el socio acepta');
reset role;
select is((select status from public.gym_members where id = :'m_app'), 'archived', 'en el origen queda archivado');
select is((select source || ':' || phone_hmac || ':' || phone_encrypted from public.gym_members
            where gym_id = :'a2' and user_id = 'd0000000-0000-4000-8000-000000000318'),
  'transfer:' || repeat('a', 64) || ':v1:k:n:c:t', 'en el destino, con su cuenta y su contacto cifrado tal cual');
select is((select count(*)::int from public.invoices i join public.gym_members m on m.id = i.gym_member_id
            where m.gym_id = :'a2' and m.user_id = 'd0000000-0000-4000-8000-000000000318'), 0, 'sin deudas en el destino');
select ok((select sum(b.balance) from public.invoice_balances b where b.gym_member_id = :'m_app') > 0,
  'la deuda queda en el gimnasio de origen');

set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
-- Que el destino ya tenga a la persona no se nota: si no, el pase serviría para averiguar quién es socio de otro gimnasio.
select public.request_member_transfer(:'a1', :'m_doble', :'b', true) as tr_doble \gset
select is(:'tr_doble'::jsonb ->> 'status', 'pending', 'ya socio del destino: queda pendiente como cualquiera (no se revela)');
select is(public.member_pending_transfer(:'a1', :'m_doble') ->> 'transfer_id', :'tr_doble'::jsonb ->> 'transfer_id',
  'la ficha ve el pase pendiente para cancelarlo');
select set_config('request.jwt.claims', :'holdX', true);
select throws_ok(format('select public.member_pending_transfer(%L, %L)', :'a1', :'m_doble'), 'P0001', 'FORBIDDEN',
  'otro gimnasio no lo ve');
select set_config('request.jwt.claims', :'doble', true);
select is(public.resolve_member_transfer((:'tr_doble'::jsonb ->> 'transfer_id')::uuid, true) ->> 'status', 'completed',
  'al aceptar, se completa');
reset role;
select is((select to_member_id::text from public.member_transfers where id = (:'tr_doble'::jsonb ->> 'transfer_id')::uuid), :'m_doble_b',
  'con la ficha que ya tenía en el destino, sin duplicarla');
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select is(public.request_member_transfer(:'a1', :'m_dup', :'a2', true) ->> 'status', 'completed',
  'con el teléfono de otro socio del destino, sale igual que siempre');
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, false)', :'a1', :'m_noapp', :'a2'), 'P0001', 'CONSENT_REQUIRED',
  'sin App, el staff tiene que declarar que el socio lo pidió');
select is(public.request_member_transfer(:'a1', :'m_noapp', :'a2', true) ->> 'status', 'completed', 'declarado, se hace en el acto');
reset role;
select is((select consent from public.member_transfers where from_member_id = :'m_noapp'), 'staff_declared', 'y queda registrado cómo');
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select is((public.chain_report(:'chain_a', current_date - 1, current_date + 1) -> 'totals' ->> 'new_members')::int, :new_before,
  'un pase dentro de la cadena no cuenta como alta');
-- Pase pendiente de Huérfano: lo usa la parte 7.
select public.request_member_transfer(:'a1', :'m_orph', :'a2', false) ->> 'transfer_id' as tr_orph \gset
reset role;

-- 7. Sin Max en el gimnasio del titular, la cadena queda en solo lectura.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'a1';
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select is((public.get_chain(:'chain_a') ->> 'writable')::boolean, false, 'se ve, en solo lectura');
select throws_ok(format('select public.invite_gym_to_chain(%L, %L)', :'chain_a', 'tap-cad-x'), 'P0001', 'CHAIN_NOT_IN_PLAN',
  'no se suman gimnasios');
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, true)', :'a2', :'m_noapp', :'a1'), 'P0001', 'CHAIN_NOT_IN_PLAN',
  'ni se transfieren socios');
select lives_ok(format($$ select public.chain_report(%L, current_date - 1, current_date + 1) $$, :'chain_a'), 'el consolidado sigue');
select set_config('request.jwt.claims', :'huerf', true);
select is(jsonb_array_length(public.my_member_transfers()), 0, 'el socio no ve un pase que no podría aceptar');
reset role;
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'a1';
set local role authenticated;
select is(jsonb_array_length(public.my_member_transfers()), 1, 'con Max de vuelta, lo ve');
select set_config('request.jwt.claims', :'rec', true);
select lives_ok(format('select public.archive_gym_member(%L, %L, null)', :'a1', :'m_orph'), 'la recepción archiva al socio');
reset role;
select is((select status from public.member_transfers where id = :'tr_orph'), 'cancelled', 'archivarlo cancela su pase pendiente');

-- 8. Salir: el gimnasio del titular no puede; los demás, cuando quieren.
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.leave_chain(%L)', :'a1'), 'P0001', 'CHAIN_HOME_GYM', 'el gimnasio del titular no sale');
select set_config('request.jwt.claims', :'ownerB', true);
select lives_ok(format('select public.leave_chain(%L)', :'b'), 'B sale de la cadena');
select set_config('request.jwt.claims', :'holder', true);
select is(jsonb_array_length(public.get_chain(:'chain_a') -> 'gyms'), 2, 'y la cadena deja de verlo');

-- 8b. Suspendido o cerrado un gimnasio, no se escribe a través de él (20261208000008): con el del titular suspendido la
-- cadena queda en solo lectura aunque tenga Max; con el de origen suspendido no se acepta el pase; el link personal no vincula.
reset role;
select id as m_app_a2 from public.gym_members where gym_id = :'a2' and user_id = 'd0000000-0000-4000-8000-000000000318' \gset
select id as m_pag_a2 from public.gym_members where gym_id = :'a2' and display_name = 'Pagador A2' \gset
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select public.invite_gym_to_chain(:'chain_a', 'tap-cad-b') ->> 'invite_id' as inv_b2 \gset
select public.request_member_transfer(:'a2', :'m_app_a2', :'a1', false) ->> 'transfer_id' as tr_back \gset
select public.create_member_invite(:'a2', :'m_pag_a2') as tok_pag \gset
reset role;
update public.gyms set status = 'suspended' where id = :'a1';
set local role authenticated;
select is((public.get_chain(:'chain_a') ->> 'writable')::boolean, false,
  'con el gimnasio del titular suspendido, la cadena queda en solo lectura');
select throws_ok(format('select public.rename_chain(%L, %L)', :'chain_a', 'Iron Max'), 'P0001', 'CHAIN_NOT_IN_PLAN', 'no se renombra');
select throws_ok(format('select public.request_member_transfer(%L, %L, %L, true)', :'a2', :'m_pag_a2', :'a1'), 'P0001', 'CHAIN_NOT_IN_PLAN',
  'ni se pasan socios');
select set_config('request.jwt.claims', :'ownerB', true);
select throws_ok(format('select public.resolve_chain_gym_invite(%L, true, %L)', :'inv_b2', 'members_money'), 'P0001', 'CHAIN_NOT_IN_PLAN',
  'ni otro gimnasio acepta compartirle sus cobros');
reset role;
update public.gyms set status = 'active' where id = :'a1';
update public.gyms set status = 'suspended' where id = :'a2';
set local role authenticated;
select set_config('request.jwt.claims', :'socio', true);
select throws_ok(format('select public.resolve_member_transfer(%L, true)', :'tr_back'), 'P0001', 'GYM_NOT_WRITABLE',
  'con el gimnasio de origen suspendido, el socio no acepta el pase');
select set_config('request.jwt.claims', :'sup', true);
select throws_ok(format('select public.accept_member_invite(%L)', :'tok_pag'), 'P0001', 'GYM_NOT_WRITABLE',
  'ni el link personal de un gimnasio suspendido vincula la cuenta');
reset role;
update public.gyms set status = 'closed' where id = :'a2';
set local role authenticated;
select throws_ok(format('select public.accept_member_invite(%L)', :'tok_pag'), 'P0001', 'GYM_NOT_WRITABLE', 'ni el de uno cerrado');
reset role;
update public.gyms set status = 'active' where id = :'a2';
select is((select status from public.gym_members where id = :'m_app_a2'), 'active', 'y la ficha del origen no se archivó');
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);

-- 9. MFA: quien activó un factor necesita aal2 también en la cadena.
reset role;
insert into public.mfa_activations (user_id) values ('d0000000-0000-4000-8000-000000000314');
set local role authenticated;
select set_config('request.jwt.claims', :'sup1', true);
select throws_ok(format('select public.get_chain(%L)', :'chain_a'), 'P0001', 'MFA_REQUIRED', 'sin segundo factor no hay consolidado');

-- 10. La Admin: cadenas, titular, gimnasios y socios; nunca la plata.
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.admin_get_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN', 'un dueño no entra a la Admin');
select set_config('request.jwt.claims', :'admin', true);
select is((select l.holder_email from public.admin_list_chains('Iron', 50, 0) l where l.chain_id = :'chain_a'), 'cad-311@tap.test',
  'la lista trae al titular');
select is((select l.gym_count from public.admin_list_chains('Iron', 50, 0) l where l.chain_id = :'chain_a'), 2, 'y cuántos gimnasios');
select is(jsonb_array_length(public.admin_get_chain(:'chain_a') -> 'gyms'), 2, 'la ficha de la cadena trae sus gimnasios');
select is(public.admin_gym_detail(:'a1') -> 'chain' ->> 'name', 'Iron Fit', 'la ficha del gimnasio dice su cadena');
select ok(public.admin_get_chain(:'chain_a')::text !~ '(collected|invoiced|pending_total|overdue_total)', 'sin plata');
select is((select l.chain_name from public.admin_list_gyms('tap-cad-a1', 50, 0) l where l.gym_id = :'a1'), 'Iron Fit',
  'la lista de gimnasios trae su cadena');

-- Los totales de plata no se cortan en numeric(12,2): cada gimnasio entra, la suma pasa de 10^10.
reset role;
insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key)
select m.gym_id, m.id, v.amount, 'ARS', 'cash', now() - interval '1 hour', 'd0000000-0000-4000-8000-000000000311', gen_random_uuid()
  from public.gym_members m
  join (values ('Pagador A1', 6000000000.00), ('Pagador A2', 5000000000.00)) v(name, amount) on v.name = m.display_name;
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select is(public.chain_report(:'chain_a', current_date - 1, current_date + 1) -> 'totals' ->> 'collected', '11000012500.50',
  'el total de la cadena puede pasar de 10^10');

-- 11. El titular que deja de ser dueño de su gimnasio pierde la cadena; otro dueño de ese gimnasio la cierra.
reset role;
insert into public.gym_staff (gym_id, user_id, role) values (:'a1', 'd0000000-0000-4000-8000-000000000320', 'owner');
update public.gym_staff set status = 'revoked' where gym_id = :'a1' and user_id = 'd0000000-0000-4000-8000-000000000311';
set local role authenticated;
select set_config('request.jwt.claims', :'holder', true);
select throws_ok(format('select public.get_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN',
  'fuera del equipo de su gimnasio, el titular ya no ve la cadena');
select throws_ok(format($$ select public.chain_report(%L, current_date - 1, current_date + 1) $$, :'chain_a'), 'P0001', 'FORBIDDEN',
  'ni la plata de ese gimnasio');
select is(jsonb_array_length(public.my_chains()), 0, 'ni la tiene en su lista');
select throws_ok(format('select public.close_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN', 'ni la puede cerrar');
select set_config('request.jwt.claims', :'owO', true);
select is((public.get_chain(:'chain_a') ->> 'writable')::boolean, false, 'para el resto queda en solo lectura');
select set_config('request.jwt.claims', :'ownA2', true);
select throws_ok(format('select public.leave_chain(%L)', :'a1'), 'P0001', 'CHAIN_HOME_GYM', 'el gimnasio del titular no sale solo');
select lives_ok(format('select public.close_chain(%L)', :'chain_a'), 'pero otro dueño de ese gimnasio cierra la cadena');
select set_config('request.jwt.claims', :'owO', true);
select throws_ok(format('select public.get_chain(%L)', :'chain_a'), 'P0001', 'FORBIDDEN', 'cerrada, ya no se ve');
reset role;
select is((select count(*)::int from public.chain_gyms where chain_id = :'chain_a'), 0, 'y sus gimnasios quedan libres');
set local role authenticated;
select set_config('request.jwt.claims', :'holdX', true);
select lives_ok(format('select public.close_chain(%L)', :'chain_x'), 'el titular cierra su cadena');
reset role;

select * from finish();
rollback;
