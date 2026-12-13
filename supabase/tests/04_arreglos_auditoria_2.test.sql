-- Segunda auditoría: tope de búsqueda de socios (#4), cuota posterior a una baja (#18) y emisión diaria (#13).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(9);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000041', 'auditoria2@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000041","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000041","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Auditoria', 'tap-auditoria-dos', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Trimestral', 'month', 3)
returning id as quarterly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from)
values (:'gym', :'weekly', 30000, :'today'::date - 90), (:'gym', :'quarterly', 80000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Baja', 'manual', 'active')
returning id as mc \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Moroso', 'manual', 'active')
returning id as md \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Semanal al dia', 'manual', 'active')
returning id as ma \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Trimestral al dia', 'manual', 'active')
returning id as mb \gset

-- #4: cargar o paginar el listado no cuenta para el tope; buscar por texto sí.
set local role authenticated;
select lives_ok(
  format($$ select count(public.search_gym_members(%L, null, null)) from generate_series(1, 130) $$, :'gym'),
  '130 cargas del listado sin búsqueda no chocan con el tope');
select public.search_gym_members(:'gym', 'Baja', null);
reset role;
select is((select coalesce(sum(hits), 0)::int from public.rate_limits
            where bucket = 'member_search:d0000000-0000-4000-8000-000000000041'),
          1, 'solo la búsqueda por texto suma al tope');

-- #18: alta hace 20 días (semanal, 7 días de anticipo): cuotas de -20, -13, -6 y +1.
-- Paga las tres primeras y parte de la de +1. Desde 20261208000001 la baja desde hoy se frena; las bajas
-- de antes sí dejaron viva esa cuota, y esa cuota no puede generar recargo ni mora.
set local role authenticated;
select public.create_membership(:'gym', :'mc', :'weekly', :'today'::date - 20) as ms_c \gset
select public.create_membership(:'gym', :'md', :'weekly', :'today'::date - 10);
select public.register_payment(:'gym', :'mc', 100000, 'cash', now(), gen_random_uuid());
select throws_ok(format($$ select public.cancel_membership(%L, %L, %L, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA') $$, :'gym', :'ms_c', :'today'),
  'P0001', 'INVOICE_HAS_PAYMENTS', 'la baja ya no deja viva la cuota posterior con pago parcial');
reset role;
-- Lo que escribía cancel_membership antes de 20261208000001 (la cuota de +1 no se anulaba por el pago).
update public.memberships
   set cancel_effective_date = :'today', cancel_reason = 'Se muda de barrio', status = 'ended', ended_at = now()
 where id = :'ms_c';

-- Simula que pasó el vencimiento de esa cuota y que el gimnasio cobra recargo desde el primer día.
alter table public.invoices disable trigger invoices_guard;
update public.invoices set due_date = :'today'::date - 5 where membership_id = :'ms_c' and period_start > :'today'::date;
-- La gracia del recargo corre desde que se creó la cuota: estas se dan por emitidas hace un mes.
update public.invoices set created_at = now() - interval '30 days' where gym_member_id in (:'mc', :'md');
alter table public.invoices enable trigger invoices_guard;
update public.gym_settings set late_fee_type = 'fixed', late_fee_value = 1000, late_fee_after_days = 0 where gym_id = :'gym';

select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.gym_member_id = :'mc' and a.kind = 'late_fee'),
          0, 'la cuota posterior a la baja no genera recargo');
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.gym_member_id = :'md' and a.kind = 'late_fee'),
          2, 'la mora de verdad sí genera recargo');

set local role authenticated;
select public.list_debtors(:'gym') as debtors \gset
reset role;
select ok(not ((:'debtors'::jsonb -> 'items') @> jsonb_build_array(jsonb_build_object('gym_member_id', :'mc'))),
          'el socio dado de baja no aparece en Morosos por esa cuota');
select ok((:'debtors'::jsonb -> 'items') @> jsonb_build_array(jsonb_build_object('gym_member_id', :'md')),
          'el moroso de verdad sí aparece');

-- #13: con la ventana en 31 días a la semanal le tocan cuotas nuevas; a la trimestral no (la próxima está a ~3 meses).
update public.gym_settings set late_fee_type = 'none', invoice_lead_days = 0 where gym_id = :'gym';
set local role authenticated;
select public.create_membership(:'gym', :'ma', :'weekly', :'today'::date - 1);
select public.create_membership(:'gym', :'mb', :'quarterly', :'today'::date - 1);
reset role;
update public.gym_settings set invoice_lead_days = 31 where gym_id = :'gym';
-- updated_at no sirve dentro de una transacción (now() no cambia): una escritura sí cambia el ctid de la fila.
select ctid::text as ctid_b from public.memberships where gym_member_id = :'mb' \gset

select private.job_emit_invoices();
select is((select count(*)::int from public.invoices where gym_member_id = :'ma'), 2,
          'la emisión diaria sigue emitiendo las cuotas que tocan');
select is((select ctid::text from public.memberships where gym_member_id = :'mb'), :'ctid_b',
          'la membresía sin cuota pendiente no se bloquea ni se reescribe');

select * from finish();
rollback;
