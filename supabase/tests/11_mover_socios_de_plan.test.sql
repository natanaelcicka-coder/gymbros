-- Pasar socios de un plan a otro (20261122000005): rige desde la próxima cuota de cada uno, sin tocar
-- cuotas emitidas ni pagos, sin doble cuota ni hueco en el período de transición.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(39);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f1100000-0000-4000-8000-000000000001', 'dueno-mover@tap.test', now(), 'authenticated', 'authenticated'),
  ('f1100000-0000-4000-8000-000000000002', 'recepcion-mover@tap.test', now(), 'authenticated', 'authenticated'),
  ('f1100000-0000-4000-8000-000000000003', 'otro-mover@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Mover', 'tap-mover-socios', 'Central') as gym \gset
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000003","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Mover Otro', 'tap-mover-otro', 'Central') as gym_b \gset
reset role;
-- Los aumentos programados no están en Free: el gimnasio de la prueba va en Estándar.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym';

insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f1100000-0000-4000-8000-000000000002', 'reception');

insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Viejo', 'month', 1)
returning id as viejo \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Nuevo', 'month', 1)
returning id as nuevo \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count, billing_anchor, fixed_day)
values (:'gym', 'Día fijo', 'month', 1, 'fixed_day', 1) returning id as fijo \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Viejo 2', 'month', 1)
returning id as viejo2 \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count, active) values (:'gym', 'Inactivo', 'month', 1, false)
returning id as inactivo \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym_b', 'Ajeno', 'month', 1)
returning id as ajeno \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'viejo', 30000, current_date - 90),
  (:'gym', :'nuevo', 50000, current_date - 90),
  (:'gym', :'fijo', 20000, current_date - 90),
  (:'gym', :'viejo2', 30000, current_date - 90),
  (:'gym', :'inactivo', 10000, current_date - 90),
  (:'gym_b', :'ajeno', 10000, current_date - 90);

-- El socio con cuotas tiene email: así el aviso queda encolado y se puede revisar.
insert into public.gym_members (gym_id, display_name, email_encrypted, email_hmac, email_hint, source, status)
values (:'gym', 'Con cuotas', 'v1:x', repeat('b', 64), 'c•••@mail.com', 'manual', 'active') returning id as con \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Sin cuotas', 'manual', 'active')
returning id as sin \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'En pausa', 'manual', 'active')
returning id as pausa \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Con baja', 'manual', 'active')
returning id as baja \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Ya en destino', 'manual', 'active')
returning id as dup \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Día fijo', 'manual', 'active')
returning id as fij \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'A día fijo', 'manual', 'active')
returning id as afi \gset

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
-- Alta hace 20 días en un plan mensual: el período 0 queda emitido y el 1 (en ~10 días) todavía no.
select public.create_membership(:'gym', :'con', :'viejo', current_date - 20) as ms_con \gset
select public.create_membership(:'gym', :'sin', :'viejo', current_date + 60) as ms_sin \gset
select public.create_membership(:'gym', :'pausa', :'viejo', current_date - 20) as ms_pausa \gset
select public.pause_membership(:'gym', :'ms_pausa', current_date + 1, current_date + 30);
select public.create_membership(:'gym', :'baja', :'viejo', current_date - 20) as ms_baja \gset
select public.cancel_membership(:'gym', :'ms_baja', current_date + 15, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select public.create_membership(:'gym', :'dup', :'viejo', current_date - 20);
select public.create_membership(:'gym', :'dup', :'nuevo', current_date - 20);
select public.create_membership(:'gym', :'fij', :'fijo', current_date - 10) as ms_fij \gset
-- Alta en un día distinto del 1: así el fin de su cobertura no cae justo en el día fijo del destino.
select public.create_membership(:'gym', :'afi', :'viejo2',
  current_date - 20 - (extract(day from current_date - 20) = 1)::int) as ms_afi \gset
select public.register_payment(:'gym', :'con', 30000, 'cash', now(), 'e1100000-0000-4000-8000-000000000001');
reset role;

-- Antes de mover: fin de la cobertura emitida de cada uno, cuotas del plan viejo, pagos y socios activos.
select private.period_start(anchor_date, 'month', 1, periods_emitted) as eff_con, periods_emitted as pe_con
  from public.memberships where id = :'ms_con' \gset
select private.period_start(anchor_date, 'month', 1, periods_emitted) as eff_fij, start_date as start_fij
  from public.memberships where id = :'ms_fij' \gset
select (select jsonb_agg(jsonb_build_object('id', i.id, 'amount', i.amount, 'voided', i.voided_at is not null,
                                            'period_end', i.period_end) order by i.id)
          from public.invoices i
         where i.membership_id in (select id from public.memberships where gym_id = :'gym' and plan_id <> :'nuevo')) as snap_inv,
       (select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount) order by p.id)
          from public.payments p where p.gym_id = :'gym') as snap_pay,
       (select jsonb_agg(jsonb_build_object('id', a.id, 'amount', a.amount) order by a.id)
          from public.payment_allocations a where a.gym_id = :'gym') as snap_alloc,
       private.gym_active_member_count(:'gym') as snap_active \gset

set local role authenticated;
-- Recepción, un extraño y anon no pueden.
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'nuevo'), 'P0001', 'FORBIDDEN',
  'recepción no puede pasar socios de plan');
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000003","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'nuevo'), 'P0001', 'FORBIDDEN',
  'un extraño no puede');

-- Destino inválido.
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'viejo'), 'P0001', 'SAME_PLAN',
  'el destino no puede ser el mismo plan');
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'inactivo'), 'P0001', 'NOT_FOUND',
  'el destino tiene que estar activo');
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'ajeno'), 'P0001', 'NOT_FOUND',
  'el destino tiene que ser del mismo gimnasio');
select throws_ok(format('select public.move_plan_members(%L, %L, null)', :'gym', :'viejo'), 'P0001', 'INVALID_INPUT',
  'sin destino no hay cambio');

select public.move_plan_members(:'gym', :'viejo', :'nuevo') as res \gset
select is(:'res'::jsonb - 'effective_from_min' - 'effective_from_max',
          '{"moved": 2, "skipped_paused": 1, "skipped_cancelling": 1, "skipped_duplicate": 1}'::jsonb,
          'pasa a dos y cuenta los que quedan como estaban');
select is((:'res'::jsonb ->> 'effective_from_min')::date, :'eff_con'::date, 'informa desde cuándo rige lo nuevo');

-- Con cuotas emitidas: la vieja cierra al fin del período emitido y la nueva arranca ahí, sin hueco.
select ok(:'pe_con'::int >= 1, 'el socio tenía cuotas emitidas');
select is((select cancel_effective_date from public.memberships where id = :'ms_con'), :'eff_con'::date,
  'la vieja cierra al fin de la cobertura emitida');
select is((select cancel_reason from public.memberships where id = :'ms_con'), 'Cambio de plan', 'con motivo "Cambio de plan"');
select is((select max(period_end) from public.invoices where membership_id = :'ms_con'), :'eff_con'::date,
  'la última cuota del plan viejo termina justo donde arranca el nuevo');
select is((select start_date from public.memberships where gym_member_id = :'con' and plan_id = :'nuevo' and status = 'active'),
  :'eff_con'::date, 'la nueva arranca al día siguiente de la cobertura');

-- Sin cuotas emitidas: la vieja se cierra sin cuotas y la nueva arranca en la misma fecha de alta.
select is((select status || ':' || (select count(*) from public.invoices i where i.membership_id = :'ms_sin')
             from public.memberships where id = :'ms_sin'), 'ended:0', 'la vieja sin cuotas se cierra ya');
select is((select start_date from public.memberships where gym_member_id = :'sin' and plan_id = :'nuevo'),
  current_date + 60, 'la nueva arranca en la misma fecha de alta');

-- Salteados: siguen igual y no tienen membresía en el destino.
select is((select count(*)::int from public.memberships
            where gym_member_id in (:'pausa', :'baja') and plan_id = :'nuevo'), 0,
  'pausa y baja programada no se mueven');
select is((select count(*)::int from public.memberships where gym_member_id = :'dup' and status = 'active'), 2,
  'el que ya estaba en el destino queda como estaba');
select is((select cancel_effective_date from public.memberships where id = :'ms_pausa'), null, 'la pausa no se tocó');

-- Plan de día fijo: la cobertura termina el próximo día fijo, no un mes después del alta.
select public.move_plan_members(:'gym', :'fijo', :'nuevo') ->> 'moved' as moved_fij \gset
select is(:'moved_fij'::int, 1, 'pasa al socio de día fijo');
select ok(extract(day from :'eff_fij'::date) = 1 and :'eff_fij'::date > :'start_fij'::date,
  'el fin de cobertura es un día 1 posterior al alta');
select is((select cancel_effective_date from public.memberships where id = :'ms_fij'), :'eff_fij'::date,
  'la vieja de día fijo cierra ese día');
select is((select max(period_end) from public.invoices where membership_id = :'ms_fij'), :'eff_fij'::date,
  'su última cuota termina ese día');
select is((select start_date from public.memberships where gym_member_id = :'fij' and plan_id = :'nuevo'), :'eff_fij'::date,
  'y la nueva arranca ese día');

-- Lo ya emitido y cobrado no cambia; los socios activos son los mismos.
reset role;
select is((select jsonb_agg(jsonb_build_object('id', i.id, 'amount', i.amount, 'voided', i.voided_at is not null,
                                               'period_end', i.period_end) order by i.id)
             from public.invoices i
            where i.membership_id in (select id from public.memberships where gym_id = :'gym' and plan_id <> :'nuevo')),
          :'snap_inv'::jsonb, 'las cuotas emitidas no cambian');
select is((select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount) order by p.id)
             from public.payments p where p.gym_id = :'gym'), :'snap_pay'::jsonb, 'los pagos no cambian');
select is((select jsonb_agg(jsonb_build_object('id', a.id, 'amount', a.amount) order by a.id)
             from public.payment_allocations a where a.gym_id = :'gym'), :'snap_alloc'::jsonb,
  'las imputaciones no cambian');
select is(private.gym_active_member_count(:'gym'), :'snap_active'::int, 'los socios activos son los mismos');

-- Aviso al socio: plan nuevo, precio y desde cuándo; sin montos en el asunto (lo arma la plantilla).
select is((select payload from public.notification_deliveries
            where gym_member_id = :'con' and template = 'plan_changed.v1'),
          jsonb_build_object('gym_name', 'Tap Mover', 'plan_name', 'Nuevo', 'amount', '50000.00',
                             'effective_from', to_char(:'eff_con'::date, 'DD/MM')),
          'el socio recibe el aviso del cambio');
select is((select count(*)::int from public.audit_logs where gym_id = :'gym' and action = 'plan.move_members'), 2,
  'una auditoría por cada vez que se pasan socios');

-- La emisión siguiente sale con el plan y el precio nuevos, y no hay doble cuota en la transición.
update public.gym_settings set invoice_lead_days = 31 where gym_id = :'gym';
select private.job_emit_invoices();
select is((select jsonb_agg(jsonb_build_object('plan', ms.plan_id, 'amount', i.amount, 'start', i.period_start))
             from public.invoices i join public.memberships ms on ms.id = i.membership_id
            where i.gym_member_id = :'con' and i.period_start >= :'eff_con'::date and i.voided_at is null),
          jsonb_build_array(jsonb_build_object('plan', :'nuevo'::uuid, 'amount', 50000.00, 'start', :'eff_con'::date)),
          'la próxima cuota es una sola, del plan nuevo y con su precio');
select is((select count(*)::int from public.invoices i
            where i.membership_id = :'ms_fij' and i.period_start >= :'eff_fij'::date), 0,
  'el plan viejo de día fijo no emite nada más: no hay doble cuota');

-- Hacia un plan de día fijo: la primera cuota nueva va el próximo día fijo, no el anterior (ese ya lo cobró
-- el plan viejo). El tramo del medio queda sin cargo: sin doble cuota y sin prorrateo.
-- La emisión de arriba ya le sacó otra cuota del plan viejo: el fin de cobertura se toma recién ahora.
select private.period_start(anchor_date, 'month', 1, periods_emitted) as eff_afi
  from public.memberships where id = :'ms_afi' \gset
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select is((public.move_plan_members(:'gym', :'viejo2', :'fijo') ->> 'moved')::int, 1, 'pasa al socio a un plan de día fijo');
reset role;
select ok((select extract(day from anchor_date) = 1 and anchor_date >= :'eff_afi'::date and start_date = :'eff_afi'::date
             from public.memberships where gym_member_id = :'afi' and plan_id = :'fijo'),
  'la nueva arranca al fin de la cobertura y su ancla es el próximo día fijo');
select is((select count(*)::int from public.invoices i join public.memberships ms on ms.id = i.membership_id
            where ms.gym_member_id = :'afi' and ms.plan_id = :'fijo' and i.period_start < :'eff_afi'::date), 0,
  'ninguna cuota del plan nuevo cubre días que ya cobró el viejo');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1100000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
-- La baja de la vieja no se corre para después (volvería a emitir el plan viejo); adelantar una baja sí se puede.
select throws_ok(format('select public.cancel_membership(%L, %L, %L, %L)', :'gym', :'ms_con', :'eff_con'::date + 30, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'P0001', 'CANCEL_ALREADY_SCHEDULED', 'la baja del cambio de plan no se posterga');
select lives_ok(format('select public.cancel_membership(%L, %L, %L, %L)', :'gym', :'ms_baja', current_date + 10, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA'),
  'una baja programada se puede adelantar');

-- Pasar de plan no es una baja en los reportes.
select is((public.report_summary(:'gym', current_date - 1, current_date + 1) ->> 'ended_memberships')::int, 0,
  'el cambio de plan no cuenta como baja');

-- Un aumento del plan viejo no le avisa a quien ya se pasó al nuevo.
select public.schedule_price_increase(:'gym', array[:'viejo']::uuid[], 10, current_date + 60, 1, true);
reset role;
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'con' and template = 'price_increase.v1'), 0,
  'el aumento del plan viejo no avisa a quien se pasó de plan');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(format('select public.move_plan_members(%L, %L, %L)', :'gym', :'viejo', :'nuevo'), '42501', null,
  'anon no puede ejecutarla');

select * from finish();
rollback;
