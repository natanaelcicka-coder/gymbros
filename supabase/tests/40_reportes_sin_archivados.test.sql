-- Tercera auditoría (16/11) #14: la deuda vencida de una ficha archivada no suma en Reportes (ni en el
-- Inicio, el informe al dueño o la cadena, que salen de private.gym_report), igual que en Morosos.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000401', 'reportes-archivados@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000401","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000401","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Reportes Archivados', 'tap-reportes-archivados', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'weekly', 40000, :'today'::date - 90);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Se fue', 'manual', 'active')
returning id as mf \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Debe', 'manual', 'active')
returning id as md \gset

-- Caso del informe: semanal desde hace 5 días (cuota de -5 vencida y sin pagar), baja desde hoy
-- (se anula la de +2) y la ficha queda archivada. Es la única deuda del gimnasio.
set local role authenticated;
select public.create_membership(:'gym', :'mf', :'weekly', :'today'::date - 5) as ms_f \gset
select public.cancel_membership(:'gym', :'ms_f', :'today'::date, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select public.archive_gym_member(:'gym', :'mf', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;

select is((select coalesce(sum(b.balance), 0)::numeric(12,2)::text from public.invoice_balances b
            where b.gym_member_id = :'mf' and b.status in ('open', 'partial') and b.due_date < :'today'::date),
          '40000.00', 'la ficha archivada tiene una cuota vencida sin pagar');

-- Cuarta auditoría B24: el resumen semanal por mail cuenta morosos con la misma regla. Con el informe
-- al dueño apagado, el gimnasio recibe el resumen cualquiera sea su plan.
insert into public.owner_report_settings (gym_id, frequency) values (:'gym', 'off');
select private.job_weekly_owner_summary();
select is((select payload ->> 'members_overdue' from public.notification_deliveries
            where gym_id = :'gym' and template = 'owner_weekly_summary.v1'),
          '0', 'el resumen semanal tampoco cuenta como morosa a la ficha archivada');

set local role authenticated;
select is(public.list_debtors(:'gym') ->> 'overdue_total', '0.00', 'Morosos no cuenta la ficha archivada');
select is(public.report_summary(:'gym', :'today'::date - 30, :'today'::date) ->> 'overdue_total', '0.00',
  'Reportes tampoco suma su deuda vencida ("Cuotas vencidas $ 0 · Nadie debe cuotas")');

-- Un moroso activo (semanal desde hace 5 días, sin pagar) sí cuenta, en los dos lados.
select public.create_membership(:'gym', :'md', :'weekly', :'today'::date - 5);
select public.list_debtors(:'gym') ->> 'overdue_total' as debtors_total \gset
select is(public.report_summary(:'gym', :'today'::date - 30, :'today'::date) ->> 'overdue_total', :'debtors_total',
  'la deuda vencida de Reportes coincide con la de Morosos');
select is(:'debtors_total'::text, '40000.00', 'y es solo la del socio activo');

-- Al desarchivar la ficha, su deuda vuelve a aparecer (no se perdió).
select public.unarchive_gym_member(:'gym', :'mf');
select is(public.report_summary(:'gym', :'today'::date - 30, :'today'::date) ->> 'overdue_total', '80000.00',
  'al desarchivar la ficha, su deuda vuelve a Reportes');

select * from finish();
rollback;
