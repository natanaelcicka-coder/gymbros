-- Auditoría 2 · hallazgo 31: planes por día o por semana emiten una sola cuota en el alta y las cuotas
-- que nacen ya vencidas no reciben recargo la misma noche.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(13);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000223', 'casosborde@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000223","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000223","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Casos Borde', 'tap-casos-borde', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
update public.gym_settings set invoice_lead_days = 7 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Pase diario', 'day', 1)
returning id as daily \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as monthly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from)
select :'gym', p.id, 20000, :'today'::date - 90 from public.gym_plans p where p.gym_id = :'gym';

insert into public.gym_members (gym_id, display_name, source, status)
select :'gym', n, 'manual', 'active'
  from unnest(array['Diario', 'Semanal', 'Mensual', 'Semanal viejo', 'Mensual viejo', 'Atrasado', 'Moroso', 'Importado']) n;
select id as m_day   from public.gym_members where gym_id = :'gym' and display_name = 'Diario' \gset
select id as m_week  from public.gym_members where gym_id = :'gym' and display_name = 'Semanal' \gset
select id as m_month from public.gym_members where gym_id = :'gym' and display_name = 'Mensual' \gset
select id as m_week3 from public.gym_members where gym_id = :'gym' and display_name = 'Semanal viejo' \gset
select id as m_mon25 from public.gym_members where gym_id = :'gym' and display_name = 'Mensual viejo' \gset
select id as m_late  from public.gym_members where gym_id = :'gym' and display_name = 'Atrasado' \gset
select id as m_owes  from public.gym_members where gym_id = :'gym' and display_name = 'Moroso' \gset
select id as m_imp   from public.gym_members where gym_id = :'gym' and display_name = 'Importado' \gset

-- 19.3: con 7 días de anticipación, el alta de hoy emite una sola cuota en cualquier plan.
set local role authenticated;
select public.create_membership(:'gym', :'m_day', :'daily', :'today'::date);
select public.create_membership(:'gym', :'m_week', :'weekly', :'today'::date);
select public.create_membership(:'gym', :'m_month', :'monthly', :'today'::date);
select public.create_membership(:'gym', :'m_week3', :'weekly', :'today'::date - 3);
select public.create_membership(:'gym', :'m_mon25', :'monthly', :'today'::date - 25);
reset role;

select is((select count(*)::int from public.invoices where gym_member_id = :'m_day'), 1,
  'el alta de un plan diario emite una sola cuota (antes 8)');
select is((select count(*)::int from public.invoices where gym_member_id = :'m_week'), 1,
  'el alta de un plan semanal emite una sola cuota (antes 2)');
select is((select count(*)::int from public.invoices where gym_member_id = :'m_month'), 1,
  'el alta de un plan mensual emite una cuota, como siempre');
select is((select array_agg(period_start order by period_start) from public.invoices where gym_member_id = :'m_week3'),
  array[:'today'::date - 3, :'today'::date + 4],
  'semanal empezado hace 3 días: la cuota en curso y la próxima, ninguna más');
select is((select count(*)::int from public.invoices where gym_member_id = :'m_mon25'), 2,
  'mensual empezado hace 25 días: la próxima cuota se adelanta 7 días, como siempre');

-- La tarea de esa misma noche no suma nada, ni con la anticipación en el máximo (31 días).
update public.gym_settings set invoice_lead_days = 31 where gym_id = :'gym';
select private.job_emit_invoices();
select is((select count(*)::int from public.invoices
            where gym_member_id in (:'m_day', :'m_week', :'m_month')), 3,
  'con 31 días de anticipación tampoco se adelanta más de una cuota');
select is((select count(*)::int from public.invoices where gym_member_id = :'m_week3'), 2,
  'el semanal con una cuota futura no recibe otra');

-- 5.1 / 19.2: recargo a los 10 días. Alta hoy con inicio hace 15 días: la cuota nace vencida.
update public.gym_settings set invoice_lead_days = 7, late_fee_type = 'fixed', late_fee_value = 1000,
       late_fee_after_days = 10 where gym_id = :'gym';
set local role authenticated;
select public.create_membership(:'gym', :'m_late', :'monthly', :'today'::date - 15);
select public.create_membership(:'gym', :'m_owes', :'monthly', :'today'::date - 11);
reset role;

create function pg_temp.late_fees(p_member uuid) returns integer language sql as $$
  select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
   where i.gym_member_id = p_member and a.kind = 'late_fee'
$$;

select private.job_apply_late_fees();
select is(pg_temp.late_fees(:'m_late'), 0, 'la cuota que nace ya vencida no recibe recargo esa misma noche');

-- Simula el paso de los días: la cuota se creó hace 10 (todavía en gracia) y después hace 11.
alter table public.invoices disable trigger invoices_guard;
update public.invoices set created_at = now() - interval '10 days' where gym_member_id = :'m_late';
select private.job_apply_late_fees();
select is(pg_temp.late_fees(:'m_late'), 0, 'a los 10 días de creada sigue en gracia');

update public.invoices set created_at = now() - interval '11 days' where gym_member_id = :'m_late';
-- La mora de siempre: cuota emitida antes de vencer (hace 30 días) y vencida hace 11.
update public.invoices set created_at = now() - interval '30 days' where gym_member_id = :'m_owes';
alter table public.invoices enable trigger invoices_guard;
select private.job_apply_late_fees();
select is(pg_temp.late_fees(:'m_late'), 1, 'pasada la gracia desde que se creó, el recargo se aplica');
select is(pg_temp.late_fees(:'m_owes'), 1, 'la cuota emitida a tiempo sigue contando la gracia desde el vencimiento');

-- 19.1: la app crea el plan con el primer precio 3 meses atrás, lo máximo que acepta un alta (15/11/2026: antes, 31 días).
select (:'today'::date - interval '3 months')::date as three \gset
set local role authenticated;
select public.create_gym_plan(:'gym', 'Plan nuevo', null, 'month', 1, 'start_date', null, 15000, :'three'::date) as fresh \gset
select lives_ok(format($$ select public.create_membership(%L, %L, %L, %L) $$, :'gym', :'m_imp', :'fresh', :'three'::date),
  'un plan creado hoy acepta el alta más atrasada que admite create_membership (3 meses)');
select throws_ok(format($$ select public.create_membership(%L, %L, %L, %L) $$, :'gym', :'m_owes', :'fresh', :'three'::date - 1),
  'P0001', 'INVALID_INPUT', 'más de 3 meses atrás no se acepta: el precio no necesita ir más lejos');
reset role;

select * from finish();
rollback;
