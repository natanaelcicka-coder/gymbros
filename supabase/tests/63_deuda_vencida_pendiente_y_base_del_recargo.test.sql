-- Decisiones del dueño del 13/12 sobre la plata del gimnasio (20261213010001..3):
-- A. En Socios, la deuda y el filtro «Con deuda» cuentan solo lo vencido, con la regla de Morosos.
-- B. «Pendiente» no cuenta fichas archivadas; su deuda se sigue viendo en la ficha.
-- C. El recargo en porcentaje se calcula sobre la cuota completa o sobre lo que el socio todavía debe.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(17);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f6300000-0000-4000-8000-000000000001', 'cobros-duena@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6300000-0000-4000-8000-000000000002', 'cobros-recepcion@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6300000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f6300000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Cobros', 'tap-cobros-d13', 'Central') as gym \gset
reset role;
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f6300000-0000-4000-8000-000000000002', 'reception');

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as monthly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'monthly', 10000, :'today'::date - 90);

insert into public.gym_members (gym_id, display_name, source, status)
select :'gym', n, 'manual', 'active' from unnest(array['T63 Vencido', 'T63 Al día', 'T63 Baja']) n;
select id as m_due  from public.gym_members where gym_id = :'gym' and display_name = 'T63 Vencido' \gset
select id as m_ok   from public.gym_members where gym_id = :'gym' and display_name = 'T63 Al día' \gset
select id as m_baja from public.gym_members where gym_id = :'gym' and display_name = 'T63 Baja' \gset

-- Vencido: la cuota de hace 25 días y la próxima, que todavía no venció. Al día: la de hoy. Baja: una cuota
-- vencida de un período que empieza el día de la baja (no es deuda, como en Morosos).
set local role authenticated;
select public.create_membership(:'gym', :'m_due', :'monthly', :'today'::date - 25);
select public.create_membership(:'gym', :'m_ok', :'monthly', :'today'::date);
select public.create_membership(:'gym', :'m_baja', :'monthly', :'today'::date - 10) as ms_baja \gset
reset role;
update public.memberships set cancel_effective_date = :'today'::date - 10 where id = :'ms_baja';

create function pg_temp.listed(p_gym uuid, p_name text) returns numeric language sql as $$
  select (e ->> 'balance_due')::numeric
    from jsonb_array_elements(public.search_gym_members(p_gym, 'T63', null, 'active', 100, 0, null)) e
   where e ->> 'display_name' = p_name;
$$;

-- A. Socios: solo lo vencido.
set local role authenticated;
select is(pg_temp.listed(:'gym', 'T63 Vencido'), 10000::numeric, 'la deuda de la lista suma la cuota vencida y no la que todavía no venció');
select is(pg_temp.listed(:'gym', 'T63 Al día'), 0::numeric, 'quien solo tiene la cuota que vence hoy no aparece con deuda');
select is(pg_temp.listed(:'gym', 'T63 Baja'), 0::numeric, 'la cuota posterior a la baja no es deuda');
select is((select array_agg(e ->> 'display_name')
             from jsonb_array_elements(public.search_gym_members(:'gym', 'T63', null, 'active', 100, 0, 'deuda')) e),
  array['T63 Vencido'], 'el filtro «Con deuda» trae solo al que tiene algo vencido');
select is((public.get_gym_member(:'gym', :'m_due') ->> 'balance_due')::numeric, 20000::numeric,
  'la ficha sigue mostrando todo el saldo pendiente');
select is((select (e ->> 'overdue_total')::numeric from jsonb_array_elements(public.list_debtors(:'gym') -> 'items') e
            where e ->> 'gym_member_id' = :'m_due'),
  pg_temp.listed(:'gym', 'T63 Vencido'), 'la deuda de la lista coincide con la de Morosos');
reset role;

-- B. «Pendiente» no cuenta fichas archivadas.
select (private.gym_report(:'gym', :'today', :'today') ->> 'pending_total')::numeric as pending_before \gset
update public.gym_members set status = 'archived' where id = :'m_due';
select is((private.gym_report(:'gym', :'today', :'today') ->> 'pending_total')::numeric, :'pending_before'::numeric - 20000,
  'archivar la ficha saca su saldo de «Pendiente»');
set local role authenticated;
select is((public.get_gym_member(:'gym', :'m_due') ->> 'balance_due')::numeric, 20000::numeric,
  'la deuda del archivado se sigue viendo en su ficha');
reset role;

-- C. Base del recargo: solo el dueño, validada y auditada.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f6300000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format($$ select public.update_gym_settings(%L, 7, 5, 7, 'percent', 10, 0, 21, 'balance') $$, :'gym'),
  'P0001', 'FORBIDDEN', 'la recepción no cambia la base del recargo');
select set_config('request.jwt.claims', '{"sub":"f6300000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format($$ select public.update_gym_settings(%L, 7, 5, 7, 'percent', 10, 0, 21, 'saldo') $$, :'gym'),
  'P0001', 'INVALID_INPUT', 'una base desconocida se rechaza');
reset role;

-- Cuota de $10.000; una socia pagó $6.666,67 (debe $3.333,33) y otra la pagó entera. Recargo 10 %, sin gracia.
create function pg_temp.fee(p_member uuid) returns numeric language sql as $$
  select sum(a.amount) from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
   where i.gym_member_id = p_member and a.kind = 'late_fee'
$$;
create function pg_temp.debtor(p_gym uuid, p_name text, p_paid numeric) returns uuid language plpgsql as $$
declare
  v_member uuid;
begin
  insert into public.gym_members (gym_id, display_name, source, status) values (p_gym, p_name, 'manual', 'active')
  returning id into v_member;
  perform public.create_membership(p_gym, v_member, (select p.id from public.gym_plans p where p.gym_id = p_gym),
                                   private.gym_today(p_gym) - 10);
  perform public.register_payment(p_gym, v_member, p_paid, 'cash', now(), gen_random_uuid());
  -- La cuota se emitió hace 10 días: si no, está en la gracia de una cuota recién creada.
  alter table public.invoices disable trigger invoices_guard;
  update public.invoices set created_at = now() - interval '10 days' where gym_member_id = v_member;
  alter table public.invoices enable trigger invoices_guard;
  return v_member;
end $$;

set local role authenticated;
select public.update_gym_settings(:'gym', 7, 5, 7, 'percent', 10, 0, 21, 'invoice');
reset role;
-- create_membership y register_payment autorizan con los claims de la dueña, que siguen puestos.
select pg_temp.debtor(:'gym', 'T63 Parcial cuota', 6666.67) as m_part1 \gset
select pg_temp.debtor(:'gym', 'T63 Pagó cuota', 10000) as m_paid1 \gset
select private.job_apply_late_fees();
select is(pg_temp.fee(:'m_part1'), 1000.00::numeric,
  'sobre la cuota completa, el 10 % de $10.000 es $1.000 aunque haya pagado una parte');
select is(pg_temp.fee(:'m_paid1'), null, 'la cuota pagada no lleva recargo');

set local role authenticated;
select public.update_gym_settings(:'gym', 7, 5, 7, 'percent', 10, 0, 21, 'balance');
reset role;
select is((select late_fee_percent_base from public.gym_settings where gym_id = :'gym'), 'balance',
  'la dueña elige «sobre lo que todavía debe»');
select is((select metadata from public.audit_logs where action = 'gym.settings' and gym_id = :'gym' order by id desc limit 1),
  '{"late_fee_percent_base": "balance", "late_fee_percent_base_before": "invoice"}'::jsonb,
  'el cambio de base queda auditado con la anterior');
set local role authenticated;
select public.update_gym_settings(:'gym', 7, 5, 7, 'percent', 10, 0, 21);
reset role;
select is((select late_fee_percent_base from public.gym_settings where gym_id = :'gym'), 'balance',
  'guardar sin la base (la app anterior) no la pisa');

select pg_temp.debtor(:'gym', 'T63 Parcial saldo', 6666.67) as m_part2 \gset
select pg_temp.debtor(:'gym', 'T63 Pagó saldo', 10000) as m_paid2 \gset
select private.job_apply_late_fees();
select is(pg_temp.fee(:'m_part2'), 333.33::numeric, 'sobre lo que debe, el 10 % de $3.333,33 es $333,33 (redondeo a centavos)');
select is(pg_temp.fee(:'m_paid2'), null, 'con base «saldo» y saldo cero no hay recargo');

select * from finish();
rollback;
