-- Auditoría 3 (16/11) · vincular y desvincular fichas (20261208000002).
-- #6: el socio dado de baja (ficha archivada) vuelve a pedir el ingreso y aprobarlo reactiva su misma ficha.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(9);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f3500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'vinc-' || n || '@tap.test', now(),
       'authenticated', 'authenticated'
  from generate_series(1, 4) n;

\set duena     '{"sub":"f3500000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'
\set recepcion '{"sub":"f3500000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}'
\set marta     '{"sub":"f3500000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}'
\set pablo     '{"sub":"f3500000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}'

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

select * from finish();
rollback;
