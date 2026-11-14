-- Auditoría 13/11, hallazgo 21: el contacto cifrado de fichas y pedidos no se lee por select directo;
-- el entrenador no recibe pistas ni busca por teléfono; "ver completo" sigue por la RPC auditada.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(22);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d2200000-0000-4000-8000-000000000001', 'dueno22@tap.test', now(), 'authenticated', 'authenticated'),
  ('d2200000-0000-4000-8000-000000000002', 'recepcion22@tap.test', now(), 'authenticated', 'authenticated'),
  ('d2200000-0000-4000-8000-000000000003', 'profe22@tap.test', now(), 'authenticated', 'authenticated'),
  ('d2200000-0000-4000-8000-000000000004', 'pedido22@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d2200000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d2200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Contactos', 'tap-contactos', 'Central') as gym \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym', 'd2200000-0000-4000-8000-000000000002', 'reception'),
  (:'gym', 'd2200000-0000-4000-8000-000000000003', 'trainer');
insert into public.gym_members (gym_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                email_encrypted, email_hmac, email_hint, source, status)
values (:'gym', 'Juan Contacto', 'v1:tel', repeat('a', 64), '1234', 'v1:mail', repeat('b', 64), 'j•••@mail.com', 'manual', 'active')
returning id as ficha \gset
insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
values (:'gym', 'd2200000-0000-4000-8000-000000000004', 'Juan Contacto', 'v1:tel', repeat('a', 64), '1234');

-- Guardia de permisos: vale para cualquier sesión, sea del rol que sea.
select is(
  (select count(*)::int
     from (values ('public.gym_members', 'phone_encrypted'), ('public.gym_members', 'email_encrypted'),
                  ('public.gym_members', 'email_hmac'), ('public.gym_members', 'phone_hint'),
                  ('public.gym_members', 'email_hint'), ('public.gym_members', 'phone_hmac'),
                  ('public.gym_join_requests', 'phone_encrypted')) c(tbl, col)
    where has_column_privilege('authenticated', c.tbl, c.col, 'SELECT')),
  0, 'authenticated no tiene select sobre el contacto cifrado, ni sobre las pistas y el índice del teléfono de la ficha');
select ok(has_column_privilege('service_role', 'public.gym_members', 'email_encrypted', 'SELECT')
          and has_column_privilege('service_role', 'public.gym_join_requests', 'phone_encrypted', 'SELECT'),
  'el cliente secreto del servidor (envío de emails) los sigue leyendo');
select ok(not has_table_privilege('anon', 'public.gym_members', 'SELECT')
          and not has_any_column_privilege('anon', 'public.gym_members', 'SELECT'),
  'anon sigue sin leer fichas');

-- Entrenador.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d2200000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select throws_ok($$ select phone_encrypted from public.gym_members $$, '42501', null, 'el entrenador no lee el teléfono cifrado');
select throws_ok($$ select email_encrypted from public.gym_members $$, '42501', null, 'ni el email cifrado');
select throws_ok($$ select phone_hint, email_hint from public.gym_members $$, '42501', null, 'ni las pistas por select directo');
select throws_ok($$ select phone_hmac from public.gym_members $$, '42501', null, 'ni el índice del teléfono, que se podía comparar afuera');
select throws_ok($$ select * from public.gym_members $$, '42501', null, 'ni con select *');
select results_eq(
  format($$ select id, display_name, status, member_number > 0 from public.gym_members where gym_id = %L $$, :'gym'),
  format($$ values (%L::uuid, 'Juan Contacto', 'active', true) $$, :'ficha'),
  'el entrenador sigue leyendo nombre, estado y número de la ficha');
select is((select count(*)::int from public.gym_members where gym_id = :'gym'), 1, 'y contando fichas');
select is(
  (select jsonb_build_array(x -> 'display_name', x -> 'phone_hint', x -> 'email_hint')
     from jsonb_array_elements(public.search_gym_members(:'gym', 'Juan', null)) x),
  '["Juan Contacto", null, null]'::jsonb, 'el buscador le devuelve la ficha sin pistas de contacto');
select throws_ok(format($$ select public.search_gym_members(%L, null, %L) $$, :'gym', repeat('a', 64)),
  'P0001', 'FORBIDDEN', 'el entrenador no busca por teléfono');

-- Recepción.
select set_config('request.jwt.claims', '{"sub":"d2200000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok($$ select phone_encrypted, email_encrypted from public.gym_members $$, '42501', null,
  'recepción no lee el contacto cifrado de las fichas');
select throws_ok($$ select phone_encrypted from public.gym_join_requests $$, '42501', null, 'ni el de los pedidos de ingreso');
-- Las dos lecturas de la pantalla Solicitudes.
select results_eq(
  format($$ select display_name, phone_hint, phone_hmac from public.gym_join_requests where gym_id = %L and status = 'pending' $$, :'gym'),
  format($$ values ('Juan Contacto', '1234', %L) $$, repeat('a', 64)),
  'recepción sigue viendo el pedido con su pista');
select throws_ok(format($$ select id from public.gym_members where gym_id = %L and phone_hmac = %L $$, :'gym', repeat('a', 64)),
  '42501', null, 'recepción tampoco filtra las fichas por el índice del teléfono');
select is(
  (select jsonb_build_array(x -> 'gym_member_id', x -> 'linked', x -> 'phone_hint', x -> 'email_hint')
     from jsonb_array_elements(public.search_gym_members(:'gym', null, repeat('a', 64), 'active', 50)) x),
  jsonb_build_array(:'ficha', false, '1234', 'j•••@mail.com'),
  'el cruce del pedido con su ficha sale por el buscador, con las pistas');
-- Con el tope de búsquedas agotado: el cruce de un pedido pendiente sigue andando, otro teléfono no.
reset role;
insert into public.rate_limits (bucket, window_start, hits)
values ('member_search:d2200000-0000-4000-8000-000000000002', to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), 1000);
set local role authenticated;
select is(jsonb_array_length(public.search_gym_members(:'gym', null, repeat('a', 64))), 1,
  'el teléfono de un pedido pendiente no gasta el tope de búsquedas');
select throws_ok(format($$ select public.search_gym_members(%L, null, %L) $$, :'gym', repeat('c', 64)),
  'P0001', 'RATE_LIMITED', 'cualquier otro teléfono sí');

-- Dueño: tampoco por select directo; "ver completo" por la RPC, que deja rastro en esa ficha.
select set_config('request.jwt.claims', '{"sub":"d2200000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select throws_ok($$ select phone_encrypted from public.gym_members $$, '42501', null, 'el dueño tampoco lo lee por select directo');
select is(public.reveal_member_contact(:'gym', :'ficha', 'phone'), 'v1:tel', 'el dueño sigue pudiendo "ver completo" por la RPC');
reset role;
select is((select count(*)::int from public.audit_logs
            where action = 'member.contact_revealed' and target_id = :'ficha'
              and actor_id = 'd2200000-0000-4000-8000-000000000001'), 1, 'y queda auditado en esa ficha');

select * from finish();
rollback;
