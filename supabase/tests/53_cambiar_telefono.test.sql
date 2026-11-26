-- Revisión del 21/11 (20261209050005): cambiar un teléfono ya cargado pide una sesión que haya entrado con
-- contraseña hace menos de 5 minutos (claim amr). Antes alcanzaba con llamar directo a set_my_phone.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(9);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000531', 'telefono@tap.test', now(), 'authenticated', 'authenticated');

-- La misma cuenta con cuatro sesiones: sin amr, con contraseña vieja, con otro factor reciente y con contraseña reciente.
select '{"sub":"d0000000-0000-4000-8000-000000000531","aal":"aal1","role":"authenticated"}' as sin_amr \gset
select jsonb_build_object('sub', 'd0000000-0000-4000-8000-000000000531', 'aal', 'aal1', 'role', 'authenticated',
         'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 3600)))::text
       as vieja \gset
select jsonb_build_object('sub', 'd0000000-0000-4000-8000-000000000531', 'aal', 'aal2', 'role', 'authenticated',
         'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint),
                                  jsonb_build_object('method', 'password', 'timestamp', 'ayer'), 'password'))::text
       as otro_factor \gset
select jsonb_build_object('sub', 'd0000000-0000-4000-8000-000000000531', 'aal', 'aal1', 'role', 'authenticated',
         'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 10)))::text
       as reciente \gset

set local role authenticated;
select set_config('request.jwt.claims', :'sin_amr', true);
select lives_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:x', repeat('1', 64), '1111'),
  'cargar el teléfono por primera vez no pide la contraseña (alta)');
select lives_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:y', repeat('1', 64), '1111'),
  'volver a guardar el mismo número tampoco');
select throws_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:x', repeat('2', 64), '2222'),
  'P0001', 'REAUTH_REQUIRED', 'cambiarlo con una sesión sin contraseña reciente se rechaza');
select set_config('request.jwt.claims', :'vieja', true);
select throws_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:x', repeat('2', 64), '2222'),
  'P0001', 'REAUTH_REQUIRED', 'una contraseña de hace una hora no alcanza');
select set_config('request.jwt.claims', :'otro_factor', true);
select throws_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:x', repeat('2', 64), '2222'),
  'P0001', 'REAUTH_REQUIRED', 'ni el segundo factor ni un claim mal formado cuentan como contraseña');
reset role;
select is((select value_hmac from public.user_contacts where user_id = 'd0000000-0000-4000-8000-000000000531'),
  repeat('1', 64), 'el teléfono no cambió');

-- Verificado en persona: el cambio con contraseña reciente pasa y, como siempre, pierde la verificación.
update public.user_contacts set verified_at = now(), verification_method = 'staff_in_person'
 where user_id = 'd0000000-0000-4000-8000-000000000531';
set local role authenticated;
select set_config('request.jwt.claims', :'reciente', true);
select lives_ok(format('select public.set_my_phone(%L, %L, %L)', 'v1:x', repeat('2', 64), '2222'),
  'con la contraseña recién verificada, el teléfono cambia');
reset role;
select is((select value_hmac || ':' || coalesce(verified_at::text, 'sin verificar') from public.user_contacts
            where user_id = 'd0000000-0000-4000-8000-000000000531'),
  repeat('2', 64) || ':sin verificar', 'queda el número nuevo, sin la verificación del anterior');
select is((select count(*)::int from public.audit_logs
            where action = 'contact.phone_set' and actor_id = 'd0000000-0000-4000-8000-000000000531'), 3,
  'solo los tres cambios que pasaron quedan auditados');

select * from finish();
rollback;
