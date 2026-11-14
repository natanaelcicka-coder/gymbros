-- Pase libre (20261128000001): N meses sin cuotas y con acceso; al terminar se vuelve a cobrar.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(15);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f2600000-0000-4000-8000-000000000001', 'dueno-pase@tap.test', now(), 'authenticated', 'authenticated'),
  ('f2600000-0000-4000-8000-000000000002', 'recepcion-pase@tap.test', now(), 'authenticated', 'authenticated'),
  ('f2600000-0000-4000-8000-000000000003', 'otro-pase@tap.test', now(), 'authenticated', 'authenticated'),
  ('f2600000-0000-4000-8000-000000000004', 'socio-pase@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Pase', 'tap-pase-libre', 'Central') as gym \gset
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Pase Otro', 'tap-pase-otro', 'Central') as gym_b \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f2600000-0000-4000-8000-000000000002', 'reception');
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as mensual \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Otro', 'month', 1)
returning id as otro_plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'mensual', 30000, :'today'::date - 400), (:'gym', :'otro_plan', 40000, :'today'::date - 400);
insert into public.gym_members (gym_id, display_name, source, status, user_id)
values (:'gym', 'Ganador', 'manual', 'active', 'f2600000-0000-4000-8000-000000000004') returning id as ganador \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pagó', 'manual', 'active')
returning id as pago \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Vuelve', 'manual', 'active')
returning id as vuelve \gset

-- El ganador se da de alta hoy: sale la cuota de hoy, sin pagar.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_membership(:'gym', :'ganador', :'mensual', :'today'::date) as ms \gset
select public.create_membership(:'gym', :'pago', :'mensual', :'today'::date) as ms_pago \gset

-- Recepción no regala meses: es plata que el gimnasio deja de cobrar.
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 6)', :'gym', :'ms', :'today'), 'P0001', 'FORBIDDEN',
  'recepción no puede otorgar un pase libre');
-- El dueño de otro gimnasio no alcanza membresías ajenas.
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 6)', :'gym_b', :'ms', :'today'), 'P0001', 'NOT_FOUND',
  'otro gimnasio no puede tocar esta membresía');

select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 6)', :'gym', :'ms', :'today'::date - 1), 'P0001', 'INVALID_INPUT',
  'no arranca en el pasado');
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 25)', :'gym', :'ms', :'today'), 'P0001', 'INVALID_INPUT',
  'tope de 24 meses');

select is(public.grant_free_pass(:'gym', :'ms', :'today', 6), (:'today'::date + interval '6 months')::date,
  'el pase de 6 meses vence 6 meses después');
reset role;
select is((select void_reason from public.invoices where membership_id = :'ms'), 'Pase libre',
  'la cuota sin pagar del rango se anula');
select is(private.member_access_status(:'ganador'), 'green', 'con el pase, el semáforo está al día');

set local role authenticated;
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 3)', :'gym', :'ms', :'today'), 'P0001', 'ALREADY_EXISTS',
  'un pase vigente no se pisa');

-- Una cuota con pago vivo dentro del rango frena el pase (primero se anula el pago o arranca después).
select public.register_payment(:'gym', :'pago', 30000, 'cash', now(), gen_random_uuid());
select throws_ok(format('select public.grant_free_pass(%L, %L, %L, 2)', :'gym', :'ms_pago', :'today'), 'P0001', 'INVOICE_HAS_PAYMENTS',
  'no se regala un mes que ya está pago');

-- El socio lo ve en su cuenta.
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000004","aal":"aal1","role":"authenticated"}', true);
select is(public.get_my_member_card(:'gym') -> 'free_pass' ->> 'until', (:'today'::date + interval '6 months')::date::text,
  'el carnet trae hasta cuándo dura el pase');

-- Con un pase vigente, pasar socios de plan lo deja como estaba (si no, le cobraría el plan nuevo).
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select is((public.move_plan_members(:'gym', :'mensual', :'otro_plan') ->> 'skipped_paused')::int, 1,
  'el socio con pase no se pasa de plan');
reset role;
select is((select plan_id from public.memberships where gym_member_id = :'ganador' and status = 'active'), :'mensual'::uuid,
  'sigue en su plan');

-- Quitarlo: termina hoy y desde mañana se vuelve a cobrar.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.end_free_pass(:'gym', :'ms');
select is((select free_until from public.memberships where id = :'ms'), null::date, 'el pase que arrancó hoy se borra al quitarlo');
select throws_ok(format('select public.end_free_pass(%L, %L)', :'gym', :'ms'), 'P0001', 'NOT_FOUND',
  'sin pase vigente no hay nada que quitar');

reset role;

-- Un pase que ya venció: los dos períodos del pase no se cobraron y el siguiente sí. Es "volver a pagar".
select (:'today'::date - interval '2 months')::date as ancla \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, free_from, free_until)
values (:'gym', :'vuelve', :'mensual', :'ancla', :'ancla', :'ancla', private.period_start(:'ancla', 'month', 1, 1) + 1)
returning id as ms_vuelve \gset
select private.emit_invoices_for_membership(:'ms_vuelve');
select is((select array_agg(period_start) from public.invoices where membership_id = :'ms_vuelve'),
  array[private.period_start(:'ancla', 'month', 1, 2)], 'al terminar el pase, la cuota siguiente sale normal');

select * from finish();
rollback;
