-- Auditoría 3 (16/11) · vincular y desvincular fichas (20261208000002).
-- #6: el socio dado de baja (ficha archivada) vuelve a pedir el ingreso y aprobarlo reactiva su misma ficha.
-- #2: la dueña desvincula la cuenta de una ficha (alguien se la quedó con un teléfono ajeno).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(27);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f3500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'vinc-' || n || '@tap.test', now(),
       'authenticated', 'authenticated'
  from generate_series(1, 6) n;

\set duena     '{"sub":"f3500000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'
\set recepcion '{"sub":"f3500000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}'
\set marta     '{"sub":"f3500000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}'
\set pablo     '{"sub":"f3500000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}'
\set atacante  '{"sub":"f3500000-0000-4000-8000-000000000005","aal":"aal1","role":"authenticated"}'
\set duenob    '{"sub":"f3500000-0000-4000-8000-000000000006","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Vincular', true, 't1', 'p1');
select public.create_gym('Tap Vincular', 'tap-vincular-fichas', 'Central') as gym \gset
select set_config('request.jwt.claims', :'marta', true);
select public.upsert_my_profile('Marta Vuelve', true, 't1', 'p1');
select set_config('request.jwt.claims', :'pablo', true);
select public.upsert_my_profile('Pablo Vuelve', true, 't1', 'p1');
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f3500000-0000-4000-8000-000000000002', 'reception');

-- Marta y Pablo tenían la app y se dieron de baja: su ficha quedó archivada. Además hay una ficha libre de Pablo.
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym', 'f3500000-0000-4000-8000-000000000003', 'Marta Vuelve', 'join_request', 'archived')
returning id as marta_ficha \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym', 'f3500000-0000-4000-8000-000000000004', 'Pablo Vuelve', 'join_request', 'archived')
returning id as pablo_ficha \gset
insert into public.gym_members (gym_id, display_name, source, status)
values (:'gym', 'Pablo Vuelve', 'manual', 'active') returning id as libre \gset

set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select public.create_join_link(:'gym') as tok \gset
select set_config('request.jwt.claims', :'marta', true);
select is(public.request_join(:'tok', false) ->> 'status', 'pending', 'con la ficha archivada puede volver a pedir');
select set_config('request.jwt.claims', :'pablo', true);
select is(public.request_join(:'tok', false) ->> 'status', 'pending', 'Pablo también');
reset role;

select r.id as req_marta from public.gym_join_requests r
 where r.gym_id = :'gym' and r.user_id = 'f3500000-0000-4000-8000-000000000003' and r.status = 'pending' \gset
select r.id as req_pablo from public.gym_join_requests r
 where r.gym_id = :'gym' and r.user_id = 'f3500000-0000-4000-8000-000000000004' and r.status = 'pending' \gset

-- Recepción aprueba: creando ficha nueva (Marta) o vinculando a otra (Pablo). Las dos vuelven a su ficha.
set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select is(public.resolve_join_request(:'gym', :'req_marta', 'approve') ->> 'gym_member_id', :'marta_ficha',
  'aprobar creando ficha devuelve la ficha de antes');
select is(public.resolve_join_request(:'gym', :'req_pablo', 'approve', :'libre') ->> 'gym_member_id', :'pablo_ficha',
  'aprobar vinculando a otra ficha también devuelve la suya');
reset role;

select is((select status from public.gym_members where id = :'marta_ficha'), 'active', 'la ficha de Marta vuelve a estar activa');
select is((select status from public.gym_members where id = :'pablo_ficha'), 'active', 'y la de Pablo');
select ok((select user_id is null from public.gym_members where id = :'libre'), 'la ficha libre sigue sin cuenta');
select is((select count(*)::int from public.gym_members
            where gym_id = :'gym' and user_id in ('f3500000-0000-4000-8000-000000000003',
                                                  'f3500000-0000-4000-8000-000000000004')), 2,
  'no se creó ninguna ficha nueva');

set local role authenticated;
select set_config('request.jwt.claims', :'marta', true);
select throws_ok(format('select public.request_join(%L, false)', :'tok'), 'P0001', 'ALREADY_LINKED',
  'con la ficha activa sigue avisando que ya está vinculada');
reset role;

-- #2: alguien con el teléfono de la socia se quedó con su ficha, y tiene un pase a otro gimnasio esperando.
set local role authenticated;
select set_config('request.jwt.claims', :'duenob', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Vincular B', 'tap-vincular-fichas-b', 'Central') as gym_b \gset
reset role;

insert into public.gym_members (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint, source, status)
values (:'gym', 'f3500000-0000-4000-8000-000000000005', 'Socia Real', 'v1:x', repeat('1', 64), '1234', 'manual',
        'active')
returning id as socia \gset
-- Revisión 21/11 (20261209050004): la cuenta que se la quedó tiene ese mismo teléfono; Marta, otro distinto al de su ficha.
insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint) values
  ('f3500000-0000-4000-8000-000000000005', 'phone', 'v1:x', repeat('1', 64), '1234'),
  ('f3500000-0000-4000-8000-000000000003', 'phone', 'v1:x', repeat('3', 64), '3333');
update public.gym_members set phone_encrypted = 'v1:x', phone_hmac = repeat('2', 64), phone_hint = '2222'
 where id = :'marta_ficha';
insert into public.chains (name, home_gym_id, created_by)
values ('Cadena Tap', :'gym', 'f3500000-0000-4000-8000-000000000001') returning id as cadena \gset
insert into public.member_transfers (chain_id, from_gym_id, from_member_id, to_gym_id, consent, requested_by)
values (:'cadena', :'gym', :'socia', :'gym_b', 'member_app', 'f3500000-0000-4000-8000-000000000001')
returning id as pase \gset

set local role authenticated;
select set_config('request.jwt.claims', :'atacante', true);
select is((select count(*)::int from public.gym_members where id = :'socia'), 1, 'la cuenta vinculada ve la ficha');
select set_config('request.jwt.claims', :'recepcion', true);
select throws_ok(format('select public.unlink_gym_member(%L, %L, null)', :'gym', :'socia'), 'P0001', 'FORBIDDEN',
  'recepción no desvincula');
select set_config('request.jwt.claims', :'duenob', true);
select throws_ok(format('select public.unlink_gym_member(%L, %L, null)', :'gym', :'socia'), 'P0001', 'FORBIDDEN',
  'el dueño de otro gimnasio tampoco');
select throws_ok(format('select public.unlink_gym_member(%L, %L, null)', :'gym_b', :'socia'), 'P0001', 'NOT_FOUND',
  'ni pasando la ficha ajena como si fuera de su gimnasio');
select set_config('request.jwt.claims', :'duena', true);
select throws_ok(format('select public.unlink_gym_member(%L, %L, %L)', :'gym', :'socia', repeat('x', 301)),
  'P0001', 'INVALID_INPUT', 'el motivo tiene un tope');
select lives_ok(format('select public.unlink_gym_member(%L, %L, %L)', :'gym', :'socia', 'No reconoce la cuenta'),
  'la dueña desvincula la ficha');
select set_config('request.jwt.claims', :'atacante', true);
select is((select count(*)::int from public.gym_members where id = :'socia'), 0, 'la cuenta ya no ve la ficha');
reset role;

select is((select status from public.member_transfers where id = :'pase'), 'cancelled', 'el pase pendiente se cancela');
select is((select status from public.gym_members where id = :'socia'), 'active', 'la ficha sigue activa, con su historia');
select is((select count(*)::int from public.audit_logs
            where action = 'member.unlink' and gym_id = :'gym' and target_id = :'socia'), 1, 'queda auditado');
select ok((select phone_encrypted is null and phone_hmac is null and phone_hint is null
             from public.gym_members where id = :'socia'), 'el teléfono de la cuenta que se sacó no queda en la ficha');
select is((select metadata ->> 'phone_cleared' from public.audit_logs
            where action = 'member.unlink' and target_id = :'socia'), 'true', 'y la auditoría dice que se borró');

-- También con la ficha archivada. Sin cuenta no hay nada que desvincular, y la socia real puede recibir su invitación.
set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select lives_ok(format('select public.archive_gym_member(%L, %L, %L)', :'gym', :'marta_ficha', 'Se fue otra vez'),
  'Marta se vuelve a ir');
select lives_ok(format('select public.unlink_gym_member(%L, %L, null)', :'gym', :'marta_ficha'),
  'una ficha archivada también se desvincula');
select throws_ok(format('select public.unlink_gym_member(%L, %L, null)', :'gym', :'socia'), 'P0001', 'NOT_FOUND',
  'una ficha sin cuenta no se desvincula');
select ok(public.create_member_invite(:'gym', :'socia') is not null, 'ahora se le puede mandar su invitación personal');
reset role;
select ok((select user_id is null from public.gym_members where id = :'marta_ficha'), 'la ficha archivada queda sin cuenta');
select is((select phone_hmac from public.gym_members where id = :'marta_ficha'), repeat('2', 64),
  'un teléfono de la ficha distinto al de la cuenta no se toca');

select * from finish();
rollback;
