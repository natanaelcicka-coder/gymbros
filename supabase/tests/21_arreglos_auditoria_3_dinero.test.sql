-- Tercera auditoría · dinero: reintento de cobro con otro monto (#2), pausa con cuota paga (#3),
-- deuda posterior a una baja en el semáforo y Reportes (#14) y recargos en solo lectura (#12).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(11);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000221', 'auditoria3@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000221","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000221","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Auditoria Tres', 'tap-auditoria-tres', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'weekly', 30000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Cobro', 'manual', 'active')
returning id as mp \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pausa', 'manual', 'active')
returning id as mz \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Baja', 'manual', 'active')
returning id as mc \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Moroso', 'manual', 'active')
returning id as ml \gset

-- #2: se cargó 1500 en vez de 15000, se cortó la red y se reintenta con la misma clave corregida.
select gen_random_uuid() as k \gset
set local role authenticated;
select public.register_payment(:'gym', :'mp', 1500, 'cash', now(), :'k') as pay1 \gset
select throws_ok(format($$ select public.register_payment(%L, %L, 15000, 'cash', now(), %L) $$, :'gym', :'mp', :'k'),
  'P0001', 'IDEMPOTENCY_MISMATCH', 'la misma clave con otro monto no se toma como el cobro ya registrado');
select is(public.register_payment(:'gym', :'mp', 1500, 'cash', now(), :'k'), :'pay1'::uuid,
  'la misma clave con los mismos datos devuelve el mismo pago (sin duplicar)');

-- #3: semanal desde hace 3 días: cuotas de -3 y +4. Paga las dos y pide pausar la semana de +4.
select public.create_membership(:'gym', :'mz', :'weekly', :'today'::date - 3) as ms_z \gset
select public.register_payment(:'gym', :'mz', 60000, 'cash', now(), gen_random_uuid());
select throws_ok(format($$ select public.pause_membership(%L, %L, %L, %L) $$, :'gym', :'ms_z', :'today'::date + 4, :'today'::date + 11),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'no se pausa un período cuya cuota ya tiene pagos');

-- #14: como en 04: alta hace 20 días, paga 100000 (tres cuotas y parte de la de +1) y se da de baja
-- desde +1. Desde 20261208000001 esa baja se frena; las de antes dejaron viva la cuota de +1 por el pago
-- parcial: se arma a mano lo que escribía cancel_membership y la simulamos vencida.
select public.create_membership(:'gym', :'mc', :'weekly', :'today'::date - 20) as ms_c \gset
select public.register_payment(:'gym', :'mc', 100000, 'cash', now(), gen_random_uuid());
reset role;
update public.memberships set cancel_effective_date = :'today'::date + 1, cancel_reason = 'Se muda de barrio'
 where id = :'ms_c';
alter table public.invoices disable trigger invoices_guard;
update public.invoices set due_date = :'today'::date - 5 where membership_id = :'ms_c' and period_start > :'today'::date;
alter table public.invoices enable trigger invoices_guard;

select is(private.member_access_status(:'mc'), 'green',
  'el semáforo no cuenta la cuota posterior a la baja (Morosos tampoco)');
set local role authenticated;
select public.list_debtors(:'gym') ->> 'overdue_total' as debtors_total \gset
select is(public.report_summary(:'gym', :'today'::date - 30, :'today'::date) ->> 'overdue_total', :'debtors_total',
  'la deuda vencida de Reportes coincide con la de Morosos');

-- #12: un moroso de verdad (cuotas de -10 y -3 vencidas) en un gimnasio en solo lectura por exceso.
select public.create_membership(:'gym', :'ml', :'weekly', :'today'::date - 10);
reset role;

-- Semáforo en el borde de la gracia: la cuota más vieja venció hace 10 días. Con 10 días de gracia hoy es
-- el último día y todavía entra; con 9, la gracia terminó ayer.
update public.gym_settings set grace_days = 10 where gym_id = :'gym';
select is(private.member_access_status(:'ml'), 'yellow', 'el último día de gracia el socio todavía entra (amarillo)');
update public.gym_settings set grace_days = 9 where gym_id = :'gym';
select is(private.member_access_status(:'ml'), 'red', 'al día siguiente de la gracia queda en rojo');

update public.gym_settings set late_fee_type = 'fixed', late_fee_value = 1000, late_fee_after_days = 0 where gym_id = :'gym';
update public.saas_plans set max_active_members = 1 where code = 'free';
update public.gym_saas_subscriptions set plan_code = 'free', over_limit_since = :'today'::date - 7 where gym_id = :'gym';
-- La gracia del recargo corre desde que se creó la cuota: estas se dan por emitidas hace un mes.
alter table public.invoices disable trigger invoices_guard;
update public.invoices set created_at = now() - interval '30 days' where gym_member_id = :'ml';
alter table public.invoices enable trigger invoices_guard;

select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.gym_member_id = :'ml' and a.kind = 'late_fee'),
          0, 'en solo lectura (no se pueden cargar pagos) no se suman recargos');
select is((select late_fees_from from public.gym_settings where gym_id = :'gym'), :'today'::date,
  'y la tarea anota el último día en que lo vio bloqueado');

-- Cuarta auditoría B23: al destrabarse, la gracia del recargo corre desde ese día (acá, 0 días).
update public.gym_saas_subscriptions set over_limit_since = null where gym_id = :'gym';
select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.gym_member_id = :'ml' and a.kind = 'late_fee'),
          0, 'al salir de solo lectura los recargos no caen todos esa misma noche');

-- La noche siguiente (se simula corriendo un día atrás la fecha anotada) ya pasó la gracia.
update public.gym_settings set late_fees_from = :'today'::date - 1 where gym_id = :'gym';
select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.gym_member_id = :'ml' and a.kind = 'late_fee'),
          2, 'pasada la gracia desde que se destrabó, los recargos vuelven a correr');

select * from finish();
rollback;
