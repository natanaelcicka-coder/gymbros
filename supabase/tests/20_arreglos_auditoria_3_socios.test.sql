-- Auditoría 3 · socios (20261125000001): vincular un pedido a una ficha con teléfono exige el mismo teléfono.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(4);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('f2100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'aud3-' || n || '@tap.test', now(),
       'authenticated', 'authenticated'
  from generate_series(1, 4) n;

\set duena  '{"sub":"f2100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Aud3', true, 't1', 'p1');
select public.create_gym('Tap Aud3 Socios', 'tap-aud3-socios', 'Central') as gym \gset
reset role;

-- La ficha de Juan tiene teléfono; la de Ana no. Tres pedidos: sin teléfono, con otro y con el mismo.
insert into public.gym_members (gym_id, display_name, phone_encrypted, phone_hmac, phone_hint, source, status)
values (:'gym', 'Juan Pérez', 'v1:x', repeat('1', 64), '1234', 'import', 'active') returning id as juan \gset
insert into public.gym_members (gym_id, display_name, source, status)
values (:'gym', 'Ana Sin Teléfono', 'manual', 'active') returning id as ana \gset
insert into public.gym_join_requests (gym_id, user_id, display_name)
values (:'gym', 'f2100000-0000-4000-8000-000000000002', 'Juan Pérez') returning id as req_sin \gset
insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
values (:'gym', 'f2100000-0000-4000-8000-000000000004', 'Juan Pérez', 'v1:y', repeat('2', 64), '9999')
returning id as req_otro \gset
insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
values (:'gym', 'f2100000-0000-4000-8000-000000000003', 'Juan Pérez', 'v1:z', repeat('1', 64), '1234')
returning id as req_igual \gset

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select throws_ok(format('select public.resolve_join_request(%L, %L, %L, %L)', :'gym', :'req_sin', 'approve', :'juan'),
  'P0001', 'CONTACT_MISMATCH', 'un pedido sin teléfono no se vincula a una ficha con teléfono');
select throws_ok(format('select public.resolve_join_request(%L, %L, %L, %L)', :'gym', :'req_otro', 'approve', :'juan'),
  'P0001', 'CONTACT_MISMATCH', 'con otro teléfono tampoco');
select is(public.resolve_join_request(:'gym', :'req_igual', 'approve', :'juan') ->> 'gym_member_id', :'juan',
  'con el mismo teléfono se vincula');
select is(public.resolve_join_request(:'gym', :'req_sin', 'approve', :'ana') ->> 'gym_member_id', :'ana',
  'una ficha sin teléfono se sigue vinculando por el nombre');
reset role;

select * from finish();
rollback;
