-- Cuarta auditoría (25/11), menores de las tareas nocturnas: un solo aviso de cuota por socio y por corrida
-- (con un plan por día salían varios cada mañana).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(3);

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
select private.job_due_reminders();
select is((select count(*)::int from public.notification_deliveries where gym_member_id = :'m_daily'), 1,
  'un solo aviso por socio, aunque la tarea corra dos veces');
select is((select d.dedupe_key from public.notification_deliveries d where d.gym_member_id = :'m_daily'),
  'overdue:' || (select b.invoice_id from public.invoice_balances b
                  where b.gym_member_id = :'m_daily' order by b.due_date limit 1) || ':email',
  'y es el de la cuota vencida más vieja');

select * from finish();
rollback;
