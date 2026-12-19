-- Auditoría 4, menores de equipo y fichas:
-- (20261209050007) quien pidió un pase no lo cancela si ya no es del equipo del gimnasio de origen;
-- (20261209050008) archivar con un motivo más largo que el tope de la auditoría da INVALID_INPUT, no un error crudo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000551', 'pase-duena@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000552', 'pase-pidio@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000553', 'pase-recepcion@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000554', 'pase-socio@tap.test', now(), 'authenticated', 'authenticated');

\set duena     '{"sub":"d0000000-0000-4000-8000-000000000551","aal":"aal2","role":"authenticated"}'
\set pidio     '{"sub":"d0000000-0000-4000-8000-000000000552","aal":"aal2","role":"authenticated"}'
\set recepcion '{"sub":"d0000000-0000-4000-8000-000000000553","aal":"aal2","role":"authenticated"}'

-- Dos gimnasios de la misma dueña en una cadena (el del titular en Max; el segundo se crea con el primero ya pago).
set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Pase', true, 't1', 'p1');
select public.create_gym('Tap Pase Origen', 'tap-pase-origen', 'Central') as origen \gset
reset role;
update public.gym_saas_subscriptions set plan_code = 'max', status = 'active', trial_ends_on = null where gym_id = :'origen';
set local role authenticated;
select public.create_gym('Tap Pase Destino', 'tap-pase-destino', 'Central') as destino \gset
reset role;
update public.gym_saas_subscriptions set plan_code = 'estandar', status = 'active', trial_ends_on = null where gym_id = :'destino';
set local role authenticated;
select public.create_chain(:'origen', 'Cadena Tap Pase') as cadena \gset
select public.add_own_gym_to_chain(:'cadena', :'destino');
reset role;

-- «Pidió» es dueño del gimnasio de origen y de la cadena; hay además una recepcionista y un socio con la app.
insert into public.gym_staff (gym_id, user_id, role) values (:'origen', 'd0000000-0000-4000-8000-000000000552', 'owner')
returning id as pidio_staff \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'origen', 'd0000000-0000-4000-8000-000000000553', 'reception');
insert into public.chain_staff (chain_id, user_id, role, all_gyms)
values (:'cadena', 'd0000000-0000-4000-8000-000000000552', 'owner', true);
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'origen', 'd0000000-0000-4000-8000-000000000554', 'Socio Pase', 'manual', 'active') returning id as socio \gset
insert into public.gym_members (gym_id, display_name, source, status)
values (:'origen', 'Para Archivar', 'manual', 'active') returning id as archivar \gset

set local role authenticated;
select set_config('request.jwt.claims', :'pidio', true);
select public.request_member_transfer(:'origen', :'socio', :'destino', false) ->> 'transfer_id' as pase \gset
-- La dueña lo saca del equipo con el pase todavía pendiente.
select set_config('request.jwt.claims', :'duena', true);
select lives_ok(format('select public.revoke_staff(%L, %L)', :'origen', :'pidio_staff'), 'la dueña saca del equipo a quien pidió el pase');
select set_config('request.jwt.claims', :'pidio', true);
select throws_ok(format('select public.cancel_member_transfer(%L)', :'pase'), 'P0001', 'FORBIDDEN',
  'quien pidió el pase y ya no es del equipo no lo cancela');
reset role;
select is((select status from public.member_transfers where id = :'pase'), 'pending', 'el pase sigue pendiente');
set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select lives_ok(format('select public.cancel_member_transfer(%L)', :'pase'), 'recepción del gimnasio de origen sí lo cancela');
reset role;
select is((select status from public.member_transfers where id = :'pase'), 'cancelled', 'y queda cancelado');

-- Motivo de archivar: llega cifrado (D13, 20261213040001); en claro da INVALID_INPUT.
set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select throws_ok(format('select public.archive_gym_member(%L, %L, %L)', :'origen', :'archivar', repeat('x', 501)),
  'P0001', 'INVALID_INPUT', 'un motivo en claro da INVALID_INPUT');
select lives_ok(format('select public.archive_gym_member(%L, %L, %L)', :'origen', :'archivar', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'con el motivo cifrado archiva');
reset role;
select is((select status from public.gym_members where id = :'archivar'), 'archived', 'la ficha quedó archivada');

select * from finish();
rollback;
