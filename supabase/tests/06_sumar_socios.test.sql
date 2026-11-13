-- Sumar socios: QR del gimnasio que se vuelve a mostrar, vistas previas sin sesión (anon),
-- invitación personal con nombre enmascarado y email, y lo básico de pedir ingreso y aprobarlo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(26);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f6000000-0000-4000-8000-000000000001', 'dueno-sumar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6000000-0000-4000-8000-000000000002', 'recepcion-sumar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6000000-0000-4000-8000-000000000003', 'entrenador-sumar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6000000-0000-4000-8000-000000000004', 'socio-sumar@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6000000-0000-4000-8000-000000000005', 'otro-sumar@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Sumar', 'tap-sumar-socios', 'Central') as gym \gset
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Lucía Gómez', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000005","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
reset role;

insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym', 'f6000000-0000-4000-8000-000000000002', 'reception'),
  (:'gym', 'f6000000-0000-4000-8000-000000000003', 'trainer');
-- El staff ya pasó los 14 días de gracia del segundo factor: sin aal2 no entra.
update public.gym_staff set created_at = now() - interval '15 days' where gym_id = :'gym';
insert into public.gym_members (gym_id, display_name, source, status)
values (:'gym', 'Lucía Gómez', 'manual', 'active') returning id as ficha \gset
insert into public.gym_members (gym_id, display_name, email_encrypted, email_hmac, email_hint, source, status)
values (:'gym', 'Juan Carlos Pérez', 'v1:x', repeat('a', 64), 'j•••@mail.com', 'manual', 'active')
returning id as juan \gset

-- QR del gimnasio: se muestra de nuevo sin regenerarlo, y solo a dueño y recepción.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select ok(public.get_join_link(:'gym') is null, 'sin QR generado no hay link');
select public.create_join_link(:'gym') as tok \gset
select is(public.get_join_link(:'gym') ->> 'token', :'tok', 'recepción vuelve a ver el mismo QR');
select is(public.get_join_link(:'gym') ->> 'token', :'tok', 'y otra vez: leerlo no lo cambia');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select is(public.get_join_link(:'gym') ->> 'token', :'tok', 'el dueño ve el mismo QR');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.get_join_link(%L)', :'gym'), 'P0001', 'FORBIDDEN', 'el entrenador no ve el QR');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000004","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.get_join_link(%L)', :'gym'), 'P0001', 'FORBIDDEN', 'un socio no ve el QR');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.get_join_link(%L)', :'gym'), 'P0001', 'MFA_REQUIRED', 'sin aal2 tampoco');

-- Vista previa: con sesión y sin sesión (anon, la bienvenida del cartel). anon no ve el QR del panel.
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}', true);
select is(public.preview_join_link(:'tok') ->> 'gym_name', 'Tap Sumar', 'con sesión se ve el gimnasio');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select array_agg(k order by k) from jsonb_object_keys(public.preview_join_link(:'tok')) k),
          array['gym_logo_path', 'gym_name'], 'sin sesión vuelven solo el nombre y el logo');
select is(public.preview_join_link(:'tok') ->> 'gym_name', 'Tap Sumar', 'sin sesión se ve el gimnasio');
select throws_ok(format('select public.preview_join_link(%L)', repeat('0', 64)), 'P0001', 'TOKEN_INVALID',
                 'un token inventado no sirve');
select throws_ok(format('select public.get_join_link(%L)', :'gym'), '42501', null,
                 'anon no puede leer el QR del panel');
reset role;

-- Regenerar revoca el anterior (y borra su token guardado).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_join_link(:'gym') as tok2 \gset
select isnt(:'tok2'::text, :'tok'::text, 'regenerar da otro QR');
select is(public.get_join_link(:'gym') ->> 'token', :'tok2', 'se muestra el nuevo');
select throws_ok(format('select public.preview_join_link(%L)', :'tok'), 'P0001', 'TOKEN_INVALID', 'el QR viejo deja de funcionar');
reset role;
select is((select count(*)::int from public.gym_join_links where gym_id = :'gym' and token is not null), 1,
          'solo el link vigente guarda su token');

-- Pedir ingreso y aprobar vinculando a la ficha que ya estaba.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}', true);
select is(public.request_join(:'tok2', false) ->> 'status', 'pending', 'el pedido queda pendiente');
select public.request_join(:'tok2', false);
reset role;
select is((select count(*)::int from public.gym_join_requests where gym_id = :'gym' and status = 'pending'), 1,
          'pedir dos veces no duplica');
select id as req from public.gym_join_requests where gym_id = :'gym' and status = 'pending' \gset
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select is(public.resolve_join_request(:'gym', :'req', 'approve', :'ficha') ->> 'gym_member_id', :'ficha',
          'aprobar vincula a la ficha elegida');
reset role;
select is((select user_id::text from public.gym_members where id = :'ficha'), 'f6000000-0000-4000-8000-000000000004',
          'la ficha queda con la cuenta del socio');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.request_join(%L, false)', :'tok2'), 'P0001', 'ALREADY_LINKED',
                 'ya vinculado no puede volver a pedir');

-- Invitación personal: nombre enmascarado antes de aceptar, y email por la bandeja de salida.
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select public.create_member_invite(:'gym', :'juan') as inv \gset
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000005","aal":"aal1","role":"authenticated"}', true);
select is(public.preview_member_invite(:'inv') ->> 'member_name', 'Juan P.', 'muestra nombre e inicial del apellido');
select is(public.preview_member_invite(:'inv') ->> 'gym_name', 'Tap Sumar', 'y el gimnasio');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select array_agg(k order by k) from jsonb_object_keys(public.preview_member_invite(:'inv')) k),
          array['gym_logo_path', 'gym_name', 'member_name'], 'sin sesión vuelve lo mismo y nada más');
reset role;
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'juan' and template = 'member_invite.v1' and channel = 'email'
              and payload ->> 'path' = '/i/' || :'inv'), 1,
          'la ficha con email recibe la invitación por email');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select public.create_member_invite(:'gym', :'juan');
select set_config('request.jwt.claims', '{"sub":"f6000000-0000-4000-8000-000000000005","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.preview_member_invite(%L)', :'inv'), 'P0001', 'TOKEN_INVALID',
                 'una invitación reemplazada ya no se previsualiza');
reset role;

select * from finish();
rollback;
