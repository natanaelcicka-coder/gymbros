-- Auditoría 3, #7 (20261208000007): una invitación al equipo solo sirve mientras quien la creó siga siendo
-- dueño activo. Antes, X dejaba una invitación de dueño a otro email suyo, Y lo sacaba, X volvía y sacaba a Y.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(16);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000381', 'sacado-x@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000382', 'sacado-y@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000383', 'sacado-x-otro@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000384', 'sacado-z@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000385', 'sacado-z-otro@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000386', 'sacado-nuevo@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000387', 'sacado-tarde@tap.test', now(), 'authenticated', 'authenticated');

\set x      '{"sub":"d0000000-0000-4000-8000-000000000381","aal":"aal2","role":"authenticated"}'
\set y      '{"sub":"d0000000-0000-4000-8000-000000000382","aal":"aal2","role":"authenticated"}'
\set x_otro '{"sub":"d0000000-0000-4000-8000-000000000383","aal":"aal2","role":"authenticated"}'
\set z      '{"sub":"d0000000-0000-4000-8000-000000000384","aal":"aal2","role":"authenticated"}'
\set z_otro '{"sub":"d0000000-0000-4000-8000-000000000385","aal":"aal2","role":"authenticated"}'
\set nuevo  '{"sub":"d0000000-0000-4000-8000-000000000386","aal":"aal2","role":"authenticated"}'
\set tarde  '{"sub":"d0000000-0000-4000-8000-000000000387","aal":"aal2","role":"authenticated"}'

select private.sha256_hex('sacado-x-otro@tap.test') as x_otro_sha \gset
select private.sha256_hex('sacado-z-otro@tap.test') as z_otro_sha \gset
select private.sha256_hex('sacado-nuevo@tap.test') as nuevo_sha \gset
select private.sha256_hex('sacado-tarde@tap.test') as tarde_sha \gset

set local role authenticated;
select set_config('request.jwt.claims', :'x', true);
select public.upsert_my_profile('Dueño X', true, 't1', 'p1');
select set_config('request.jwt.claims', :'x_otro', true);
select public.upsert_my_profile('Dueño X otra cuenta', true, 't1', 'p1');
select set_config('request.jwt.claims', :'z_otro', true);
select public.upsert_my_profile('Dueño Z otra cuenta', true, 't1', 'p1');
select set_config('request.jwt.claims', :'nuevo', true);
select public.upsert_my_profile('Nuevo', true, 't1', 'p1');
select set_config('request.jwt.claims', :'tarde', true);
select public.upsert_my_profile('Llega tarde', true, 't1', 'p1');
select set_config('request.jwt.claims', :'x', true);
select public.create_gym('Tap Dueño Sacado', 'tap-dueno-sacado', 'Central') as gym \gset
reset role;

-- Tres dueños (X, Y y Z): hace falta un plan con 3 lugares o más en el equipo.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym';
insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym', 'd0000000-0000-4000-8000-000000000382', 'owner'),
  (:'gym', 'd0000000-0000-4000-8000-000000000384', 'owner');
select id as x_staff from public.gym_staff where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000381' \gset
select id as y_staff from public.gym_staff where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000382' \gset
select id as z_staff from public.gym_staff where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000384' \gset

-- X deja una invitación de dueño a otro email suyo; Z, una de recepción a otro email suyo.
set local role authenticated;
select set_config('request.jwt.claims', :'x', true);
select public.invite_staff(:'gym', :'x_otro_sha', 's•••@tap.test', 'owner') as tok_x \gset
select set_config('request.jwt.claims', :'z', true);
select public.invite_staff(:'gym', :'z_otro_sha', 's•••@tap.test', 'reception') as tok_z \gset

-- 1. Y saca a X: la invitación que dejó X ya no sirve, y X no puede sacar a Y.
select set_config('request.jwt.claims', :'y', true);
select public.revoke_staff(:'gym', :'x_staff');
select set_config('request.jwt.claims', :'x_otro', true);
select throws_ok(format('select public.accept_staff_invite(%L)', :'tok_x'), 'P0001', 'TOKEN_INVALID',
  'la invitación que dejó X no sirve después de que Y lo saca');
select throws_ok(format('select public.revoke_staff(%L, %L)', :'gym', :'y_staff'), 'P0001', 'FORBIDDEN',
  'y X, con su otra cuenta, no puede sacar a Y');
reset role;
select is((select count(*)::int from public.gym_staff
            where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000383'), 0,
  'la otra cuenta de X no quedó en el equipo');
select is((select status || ':' || role from public.gym_staff where id = :'y_staff'), 'active:owner',
  'Y sigue siendo dueño');
select is((select count(*)::int from public.gym_staff_invites
            where gym_id = :'gym' and accepted_at is not null), 0, 'ninguna invitación quedó aceptada');
-- Revisión 21/11 (20261209050002): además queda anulada, así no ocupa un lugar del equipo hasta que venza.
select is((select count(*)::int from public.gym_staff_invites
            where gym_id = :'gym' and created_by = 'd0000000-0000-4000-8000-000000000381'
              and accepted_at is null and revoked_at is null), 0, 'sacar a X anula su invitación pendiente');
select is((select count(*)::int from public.gym_staff_invites
            where gym_id = :'gym' and created_by = 'd0000000-0000-4000-8000-000000000384'
              and accepted_at is null and revoked_at is null), 1, 'y no toca la de Z, que sigue siendo dueño');

-- 2. Bajar de rol también la anula: Y pasa a Z a entrenador.
set local role authenticated;
select set_config('request.jwt.claims', :'y', true);
select public.change_staff_role(:'gym', :'z_staff', 'trainer');
select set_config('request.jwt.claims', :'z_otro', true);
select throws_ok(format('select public.accept_staff_invite(%L)', :'tok_z'), 'P0001', 'TOKEN_INVALID',
  'la invitación de un dueño bajado a entrenador no sirve');
reset role;
select is((select count(*)::int from public.gym_staff_invites
            where gym_id = :'gym' and created_by = 'd0000000-0000-4000-8000-000000000384'
              and accepted_at is null and revoked_at is null), 0, 'bajar de rol a Z anula su invitación pendiente');
set local role authenticated;

-- 3. La invitación de un dueño que sigue en el equipo anda como siempre.
select set_config('request.jwt.claims', :'y', true);
select public.invite_staff(:'gym', :'nuevo_sha', 's•••@tap.test', 'trainer') as tok_y \gset
select set_config('request.jwt.claims', :'nuevo', true);
select lives_ok(format('select public.accept_staff_invite(%L)', :'tok_y'), 'la invitación de Y, que sigue siendo dueño, anda');
reset role;
select is((select role from public.gym_staff
            where gym_id = :'gym' and user_id = 'd0000000-0000-4000-8000-000000000386' and status = 'active'), 'trainer',
  'y el invitado entra con su rol');

-- 4. Revisión 21/11 (20261209050003): con el gimnasio suspendido o cerrado, una invitación vigente no suma gente,
--    ni al equipo ni a la cadena. Y arma las dos invitaciones (la cadena pide Max) antes de que lo suspendan.
update public.gym_saas_subscriptions set plan_code = 'max' where gym_id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'y', true);
select public.invite_staff(:'gym', :'tarde_sha', 's•••@tap.test', 'reception') as tok_equipo \gset
select public.create_chain(:'gym', 'Cadena Tap Sacado') as chain \gset
select public.invite_chain_staff(:'chain', :'tarde_sha', 's•••@tap.test', 'supervisor', true, null) as tok_cadena \gset
reset role;
update public.gyms set status = 'suspended' where id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'tarde', true);
select throws_ok(format('select public.accept_staff_invite(%L)', :'tok_equipo'), 'P0001', 'GYM_NOT_WRITABLE',
  'la invitación al equipo de un gimnasio suspendido no se acepta');
select throws_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_cadena'), 'P0001', 'GYM_NOT_WRITABLE',
  'ni la invitación a la cadena, con el gimnasio del titular suspendido');
reset role;
update public.gyms set status = 'closed' where id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'tarde', true);
select throws_ok(format('select public.accept_staff_invite(%L)', :'tok_equipo'), 'P0001', 'GYM_NOT_WRITABLE',
  'tampoco la de un gimnasio cerrado');
reset role;
update public.gyms set status = 'active' where id = :'gym';
set local role authenticated;
select set_config('request.jwt.claims', :'tarde', true);
select lives_ok(format('select public.accept_staff_invite(%L)', :'tok_equipo'), 'con el gimnasio activo, la misma invitación al equipo anda');
select lives_ok(format('select public.accept_chain_staff_invite(%L)', :'tok_cadena'), 'y la de la cadena también');
reset role;

select * from finish();
rollback;
