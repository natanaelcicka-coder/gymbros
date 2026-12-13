-- Cuarta auditoría (25/11), menores de las tareas nocturnas: un solo aviso de cuota por socio y por corrida
-- (con un plan por día salían varios cada mañana), y ni avisos ni recargos para una ficha archivada.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(9);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000481', 'avisos-cuota@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000481","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000481","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Avisos Cuota', 'tap-avisos-cuota', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Pase diario', 'day', 1)
returning id as daily \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'daily', 1000, :'today'::date - 30);
-- Sin cuenta pero con email cargado: el aviso es una sola entrega (email).
insert into public.gym_members (gym_id, display_name, source, status, email_encrypted, email_hmac, email_hint)
values (:'gym', 'Diario', 'manual', 'active', 'v1:k:n:c:t', repeat('d', 64), 'd@x') returning id as m_daily \gset

-- Plan por día desde anteayer, sin pagar: las cuotas de anteayer y de ayer están vencidas.
set local role authenticated;
select public.create_membership(:'gym', :'m_daily', :'daily', :'today'::date - 2);
reset role;
select is((select count(*)::int from public.invoice_balances b
            where b.gym_member_id = :'m_daily' and b.status = 'open' and b.due_date < :'today'::date),
          2, 'el plan por día deja dos cuotas vencidas dentro de la ventana del aviso');

select private.job_due_reminders();
select is((select count(*)::int from public.notification_deliveries where gym_member_id = :'m_daily'), 1,
  'un solo aviso por socio y por corrida');
select is((select d.dedupe_key from public.notification_deliveries d where d.gym_member_id = :'m_daily'),
  'overdue:' || (select b.invoice_id from public.invoice_balances b
                  where b.gym_member_id = :'m_daily' order by b.due_date limit 1) || ':email',
  'y es el de la cuota vencida más vieja');
-- Ronda 2: la corrida siguiente no vuelve a elegir la cuota ya avisada.
select private.job_due_reminders();
select is((select count(distinct d.dedupe_key)::int from public.notification_deliveries d where d.gym_member_id = :'m_daily'), 2,
  'la corrida siguiente avisa la otra cuota vencida, sin repetir la ya avisada');

-- Ronda 2: dos cuotas abiertas (como con dos planes) y due_soon_days = 1. La A venció ayer y ya se avisó;
-- la B vence mañana: su «por vencer» tiene un solo día posible y no puede quedar tapado por la A.
update public.gym_settings set due_soon_days = 1 where gym_id = :'gym';
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as monthly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'monthly', 30000, :'today'::date - 30)
returning id as monthly_price \gset
insert into public.gym_members (gym_id, display_name, source, status, email_encrypted, email_hmac, email_hint)
values (:'gym', 'Dos cuotas', 'manual', 'active', 'v1:k:n:c:t', repeat('f', 64), 'f@x') returning id as m_two \gset
set local role authenticated;
select public.create_membership(:'gym', :'m_two', :'monthly', :'today'::date - 1) as ms_two \gset
reset role;
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date,
                             amount, currency, plan_price_id)
values (:'gym', :'m_two', :'ms_two', 90, :'today'::date + 1, :'today'::date + 31, :'today'::date + 1, 1000, 'ARS', :'monthly_price')
returning id as inv_b \gset
select private.job_due_reminders();
select private.job_due_reminders();
select is((select count(*)::int from public.notification_deliveries where dedupe_key = 'due_soon:' || :'inv_b' || ':email'), 1,
  'la cuota vencida ya avisada no tapa el «por vencer» de la otra');

-- Ficha archivada con una cuota vencida (semanal desde anteayer, baja desde hoy). El gimnasio cobra
-- recargo desde el primer día; la cuota se da por emitida hace un mes para que la gracia no la tape.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as weekly \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'weekly', 40000, :'today'::date - 30);
insert into public.gym_members (gym_id, display_name, source, status, email_encrypted, email_hmac, email_hint)
values (:'gym', 'Se fue', 'manual', 'active', 'v1:k:n:c:t', repeat('e', 64), 'e@x') returning id as m_gone \gset
set local role authenticated;
select public.create_membership(:'gym', :'m_gone', :'weekly', :'today'::date - 2) as ms_gone \gset
select public.cancel_membership(:'gym', :'ms_gone', :'today'::date, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
select public.archive_gym_member(:'gym', :'m_gone', 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA');
reset role;
update public.gym_settings set late_fee_type = 'fixed', late_fee_value = 1000, late_fee_after_days = 0 where gym_id = :'gym';
alter table public.invoices disable trigger invoices_guard;
update public.invoices set created_at = now() - interval '30 days' where gym_member_id = :'m_gone';
alter table public.invoices enable trigger invoices_guard;

create function pg_temp.late_fees(p_member uuid) returns integer language sql as $$
  select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
   where i.gym_member_id = p_member and a.kind = 'late_fee'
$$;

select private.job_due_reminders();
select private.job_apply_late_fees();
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'m_gone' and template = 'invoice_overdue.v1'), 0,
  'una ficha archivada no recibe recordatorios de cuota');
select is(pg_temp.late_fees(:'m_gone'), 0, 'ni se le suman recargos por mora');

-- Si vuelve, la deuda sigue ahí y las tareas la toman de nuevo.
set local role authenticated;
select public.unarchive_gym_member(:'gym', :'m_gone');
reset role;
select private.job_due_reminders();
select private.job_apply_late_fees();
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'m_gone' and template = 'invoice_overdue.v1'), 1,
  'al reactivar la ficha vuelve el recordatorio');
select is(pg_temp.late_fees(:'m_gone'), 1, 'y el recargo');

select * from finish();
rollback;
