-- Pase libre (20261128000001): N meses sin cuotas y con acceso; al terminar se vuelve a cobrar.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(22);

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
-- Auditoría 3 #5: la cuota de hoy que el pase había anulado vuelve a estar vigente.
select is((select count(*)::int from public.invoices where membership_id = :'ms' and voided_at is null), 1,
  'al quitar el pase vuelve a cobrarse la cuota que había anulado');

-- Un pase que ya venció: los dos períodos del pase no se cobraron y el siguiente sí. Es "volver a pagar".
select (:'today'::date - interval '2 months')::date as ancla \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, free_from, free_until)
values (:'gym', :'vuelve', :'mensual', :'ancla', :'ancla', :'ancla', private.period_start(:'ancla', 'month', 1, 1) + 1)
returning id as ms_vuelve \gset
select private.emit_invoices_for_membership(:'ms_vuelve');
select is((select array_agg(period_start) from public.invoices where membership_id = :'ms_vuelve'),
  array[private.period_start(:'ancla', 'month', 1, 2)], 'al terminar el pase, la cuota siguiente sale normal');

-- Auditoría 3 #5: quitar el pase deja exactamente una cuota vigente por período desde hoy.
-- Plan semanal y 7 días de anticipación (el valor por defecto): la cuota de dentro de 5 días ya está emitida.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as semanal \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'semanal', 10000, :'today'::date - 400);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Adelantada', 'manual', 'active')
returning id as adelantada \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Salteada', 'manual', 'active')
returning id as salteada \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pausada', 'manual', 'active')
returning id as pausada \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Se va', 'manual', 'active')
returning id as se_va \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Con saldo', 'manual', 'active')
returning id as con_saldo \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Solo baja', 'manual', 'active')
returning id as solo_baja \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'adelantada', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_adel \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'pausada', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_pausada \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'se_va', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_se_va \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'con_saldo', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_saldo \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'solo_baja', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_solo_baja \gset
-- Un pase que arrancó hace 11 días: la emisión salteó los períodos 0, 1 y el 2 (empieza en 3 días).
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, free_from, free_until)
values (:'gym', :'salteada', :'semanal', :'today'::date - 11, :'today'::date - 11, :'today'::date - 11, :'today'::date + 60)
returning id as ms_salt \gset
select private.emit_invoices_for_membership(id) from public.memberships
 where id in (:'ms_adel', :'ms_pausada', :'ms_se_va', :'ms_saldo', :'ms_solo_baja', :'ms_salt');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f2600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.grant_free_pass(:'gym', id, :'today', 6) from public.memberships
 where id in (:'ms_adel', :'ms_pausada', :'ms_se_va', :'ms_saldo');
-- Una pausa y una baja que tapan la cuota de dentro de 5 días: esa no se cobra igual.
select public.pause_membership(:'gym', :'ms_pausada', :'today'::date + 1, :'today'::date + 30);
select public.cancel_membership(:'gym', :'ms_se_va', :'today'::date + 1, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
-- Una baja sin pase: su cuota anulada no es de las que se pueden revivir (pase libre o pausa).
select public.cancel_membership(:'gym', :'ms_solo_baja', :'today'::date + 1, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
-- Paga la cuota en curso y le quedan 10000 de saldo a favor.
select public.register_payment(:'gym', :'con_saldo', 20000, 'cash', now(), gen_random_uuid());
select public.end_free_pass(:'gym', id) from public.memberships
 where id in (:'ms_adel', :'ms_pausada', :'ms_se_va', :'ms_saldo', :'ms_salt');
reset role;

select is((select array_agg(period_index order by period_index) from public.invoices
            where membership_id = :'ms_adel' and voided_at is null), array[0, 1],
  'la cuota ya emitida que anuló el pase vuelve: una vigente por período');
select is((select array_agg(period_start order by period_start) from public.invoices
            where membership_id = :'ms_salt' and voided_at is null), array[:'today'::date + 3],
  'el período que la emisión salteó por el pase se emite al quitarlo (los ya empezados no se cobran)');
select is((select count(*)::int from public.invoices where membership_id = :'ms_pausada' and voided_at is null), 1,
  'la cuota que cae en una pausa sigue anulada');
select is((select count(*)::int from public.invoices where membership_id = :'ms_se_va' and voided_at is null), 1,
  'la cuota posterior a la baja sigue anulada');
select is((select b.status from public.invoice_balances b join public.invoices i on i.id = b.invoice_id
            where i.membership_id = :'ms_saldo' and i.period_index = 1), 'paid',
  'el saldo a favor paga la cuota que vuelve');
select throws_like(format($$ update public.invoices set voided_at = null, void_reason = null where membership_id = %L and voided_at is not null $$,
                          :'ms_solo_baja'), '%IMMUTABLE_ROW%', 'una cuota anulada por otro motivo sigue inmutable');

select * from finish();
rollback;
