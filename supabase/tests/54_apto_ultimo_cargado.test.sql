-- Auditoría 4, B18 (20261209050006): el apto que vale es el ÚLTIMO cargado, en el kiosco, la ficha, la lista y el
-- filtro «apto». Antes la ficha y la lista miraban el vencimiento más lejano: un apto cargado con la fecha mal
-- quedaba «vigente» para siempre (no se edita ni se borra) aunque el kiosco dijera «vencido».
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(12);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000541', 'apto-duena@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000542', 'apto-recepcion@tap.test', now(), 'authenticated', 'authenticated');

\set duena     '{"sub":"d0000000-0000-4000-8000-000000000541","aal":"aal2","role":"authenticated"}'
\set recepcion '{"sub":"d0000000-0000-4000-8000-000000000542","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select public.upsert_my_profile('Dueña Apto', true, 't1', 'p1');
select public.create_gym('Tap Apto Último', 'tap-apto-ultimo', 'Central') as gym \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'd0000000-0000-4000-8000-000000000542', 'reception');
select private.gym_today(:'gym') as today \gset

-- Un apto viejo cargado con la fecha mal (vence en 10 años) y después el bueno, que ya venció.
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Dos Aptos', 'manual', 'active')
returning id as socio \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Sin Apto', 'manual', 'active');
insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by, created_at) values
  (:'gym', :'socio', :'today'::date + 3650, 'd0000000-0000-4000-8000-000000000542', now() - interval '2 days'),
  (:'gym', :'socio', :'today'::date - 1, 'd0000000-0000-4000-8000-000000000542', now() - interval '1 day');

select is(private.medical_valid(:'socio'), false, 'el kiosco mira el último cargado: vencido');
set local role authenticated;
select set_config('request.jwt.claims', :'duena', true);
select is(public.get_gym_member(:'gym', :'socio') ->> 'medical_valid', 'false', 'la ficha también dice vencido');
select is(public.get_gym_member(:'gym', :'socio') ->> 'medical_expires_on', (:'today'::date - 1)::text,
  'la dueña ve el vencimiento del último apto, no el más lejano');
select is((select string_agg(r ->> 'display_name', ',' order by r ->> 'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'apto')) r),
  'Dos Aptos,Sin Apto', 'el filtro «apto» lo trae, junto con el que no tiene ninguno');
select set_config('request.jwt.claims', :'recepcion', true);
select is((select r ->> 'medical_valid' from jsonb_array_elements(public.search_gym_members(:'gym', 'Dos Aptos', null)) r),
  'false', 'la lista también dice vencido');
select is(public.get_gym_member(:'gym', :'socio') ? 'medical_expires_on', false, 'recepción sigue sin ver la fecha');
reset role;

-- Se corrige cargando otro: vence en 20 días.
insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by)
values (:'gym', :'socio', :'today'::date + 20, 'd0000000-0000-4000-8000-000000000542');

select is(private.medical_valid(:'socio'), true, 'con el nuevo, el kiosco dice vigente');
set local role authenticated;
select set_config('request.jwt.claims', :'recepcion', true);
select is(public.get_gym_member(:'gym', :'socio') ->> 'medical_valid', 'true', 'la ficha dice vigente');
select is((select r ->> 'medical_valid' from jsonb_array_elements(public.search_gym_members(:'gym', 'Dos Aptos', null)) r),
  'true', 'la lista dice vigente');
select is((select string_agg(r ->> 'display_name', ',')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'apto')) r),
  'Sin Apto', 'recepción ya no lo ve en el filtro «apto»');
select set_config('request.jwt.claims', :'duena', true);
select is(public.get_gym_member(:'gym', :'socio') ->> 'medical_expires_on', (:'today'::date + 20)::text,
  'la dueña ve la fecha nueva');
select is((select string_agg(r ->> 'display_name', ',' order by r ->> 'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', null, null, 'active', 30, 0, 'apto')) r),
  'Dos Aptos,Sin Apto', 'la dueña lo sigue viendo: vence dentro de los 30 días');
reset role;

select * from finish();
rollback;
