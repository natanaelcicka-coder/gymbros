-- Insignias (20261207000001): valores, premio al check-in con aviso una sola vez, carga silenciosa, ¡Volviste!,
-- pago puntual, preferencia de motivación, my_badges y mark_badges_seen. Dos ingresos el mismo día cuentan uno (20261208000011).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(30);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f3300000-0000-4000-8000-000000000001', 'duena-insignias@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3300000-0000-4000-8000-000000000002', 'socia-insignias@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3300000-0000-4000-8000-000000000003', 'vuelve-insignias@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3300000-0000-4000-8000-000000000004', 'sinmotivacion-insignias@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3300000-0000-4000-8000-000000000005', 'otro-insignias@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3300000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f3300000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Insignias', 'tap-insignias', 'Central') as gym \gset
reset role;

select id as branch from public.gym_branches where gym_id = :'gym' limit 1 \gset
select private.gym_today(:'gym') as today \gset
insert into public.gym_members (gym_id, display_name, source, status, user_id) values
  (:'gym', 'Socia', 'manual', 'active', 'f3300000-0000-4000-8000-000000000002') returning id as socia \gset
insert into public.gym_members (gym_id, display_name, source, status, user_id) values
  (:'gym', 'Vuelve', 'manual', 'active', 'f3300000-0000-4000-8000-000000000003') returning id as vuelve \gset
insert into public.gym_members (gym_id, display_name, source, status, user_id) values
  (:'gym', 'Sin motivación', 'manual', 'active', 'f3300000-0000-4000-8000-000000000004') returning id as quieto \gset
insert into public.notification_preferences (user_id, motivation_enabled) values ('f3300000-0000-4000-8000-000000000004', false);

-- Socia: 9 check-ins a las 7 de la mañana, uno por semana hacia atrás desde la pasada (racha de 9 semanas).
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
select :'gym', :'branch', :'socia', 'manual', 'green',
       ((date_trunc('week', :'today'::date) - (w * 7 - 1) * interval '1 day')::date + time '07:00')
         at time zone 'America/Argentina/Buenos_Aires'
  from generate_series(1, 9) w;

select is((select value from private.badge_values(:'socia') where badge = 'visits'), 9, 'cuenta los entrenamientos');
select is((select value from private.badge_values(:'socia') where badge = 'early'), 9, 'cuenta los de antes de las 8');
select is((select value from private.badge_values(:'socia') where badge = 'streak'), 9,
  'la racha cuenta desde la semana pasada si todavía no vino esta');

-- Carga silenciosa: quedan anotadas y vistas, sin avisos.
select is(jsonb_array_length(private.award_badges(:'socia', false)) > 0, true, 'la carga inicial anota las que ya tenía');
select is((select count(*)::int from public.member_badges where gym_member_id = :'socia' and seen_at is null), 0,
  'la carga inicial las deja vistas');
select is((select count(*)::int from public.notification_deliveries where gym_member_id = :'socia'), 0,
  'la carga inicial no avisa');
select is((select level from public.member_badges where gym_member_id = :'socia' and badge = 'streak' order by level desc limit 1),
  8, 'racha: la meta más alta alcanzada');

-- Un check-in más (el décimo, hoy a las 22): 10 entrenamientos y su aviso, una sola vez.
-- Se mira solo «visits»: a fin de mes ese mismo ingreso también gana «Este mes» y sumaba avisos según el día del calendario.
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
values (:'gym', :'branch', :'socia', 'manual', 'green', (:'today'::date + time '22:00') at time zone 'America/Argentina/Buenos_Aires');
select ok(private.award_badges(:'socia') @> '[{"badge":"visits","level":10}]', 'el décimo check-in gana 10 entrenamientos');
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'socia' and template = 'badge_earned.v1' and payload->>'badge' = 'visits'), 2,
  'avisa por email y push');
select is((select count(*)::int from public.notifications
            where user_id = 'f3300000-0000-4000-8000-000000000002' and template = 'badge_earned.v1'
              and payload->>'badge' = 'visits'), 1,
  'y deja el aviso en la app (un aviso por insignia nueva)');
select is(private.award_badges(:'socia'), '[]'::jsonb, 'otra vez no gana nada');
select is((select count(*)::int from public.notification_deliveries
            where gym_member_id = :'socia' and payload->>'badge' = 'visits'), 2, 'ni avisa de nuevo');

-- Dos ingresos el mismo día son un solo entrenamiento (20261208000011): otro hoy a las 22:30 y otro a las 7:30 del día
-- del primero. No suman en ninguna insignia de entrenamientos ni ganan niveles.
select max(value) filter (where badge = 'month') as month_before,
       max(value) filter (where badge = 'weekend') as weekend_before
  from private.badge_values(:'socia') \gset
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at) values
  (:'gym', :'branch', :'socia', 'manual', 'green', (:'today'::date + time '22:30') at time zone 'America/Argentina/Buenos_Aires'),
  (:'gym', :'branch', :'socia', 'manual', 'green',
   ((date_trunc('week', :'today'::date) - 6 * interval '1 day')::date + time '07:30') at time zone 'America/Argentina/Buenos_Aires');
select is((select value from private.badge_values(:'socia') where badge = 'visits'), 10,
  'dos ingresos el mismo día cuentan como un entrenamiento');
select is((select value from private.badge_values(:'socia') where badge = 'early'), 9, 'también antes de las 8');
select is((select value from private.badge_values(:'socia') where badge = 'late'), 1, 'y después de las 21');
select is((select value from private.badge_values(:'socia') where badge = 'month'), :month_before, 'ni en el mes');
select is((select value from private.badge_values(:'socia') where badge = 'weekend'), :weekend_before, 'ni el fin de semana');
select is(private.award_badges(:'socia'), '[]'::jsonb, 'así que no gana niveles ni avisos');

-- ¡Volviste!: un check-in después de 40 días sin venir.
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at) values
  (:'gym', :'branch', :'vuelve', 'manual', 'green', now() - interval '40 days'),
  (:'gym', :'branch', :'vuelve', 'manual', 'green', now());
select ok(private.award_badges(:'vuelve') @> '[{"badge":"comeback","level":1}]', 'volver después de un mes gana ¡Volviste!');

-- Sin motivación: gana la insignia pero no se le avisa.
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status)
values (:'gym', :'branch', :'quieto', 'manual', 'green');
select ok(private.award_badges(:'quieto') @> '[{"badge":"visits","level":1}]', 'sin motivación igual gana la insignia');
select is((select count(*)::int from public.notification_deliveries where gym_member_id = :'quieto'), 0,
  'pero no recibe el aviso');

-- Pago puntual: tres cuotas vencidas pagadas a tiempo y, antes, una pagada tarde.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as plan \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'plan', 1000, :'today'::date - 200)
returning id as price \gset
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'socia', :'plan', :'today'::date - 150, :'today'::date - 150) returning id as ms \gset
insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
select :'gym', :'socia', :'ms', k, :'today'::date - 150 + k * 30, :'today'::date - 121 + k * 30, :'today'::date - 150 + k * 30,
       1000, 'ARS', :'price'
  from generate_series(0, 3) k;
insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key)
select :'gym', :'socia', 1000, 'ARS', 'cash',
       -- La primera cuota (k = 0) se pagó 5 días tarde; las otras, 2 días antes.
       ((i.due_date + case when i.period_index = 0 then 5 else -2 end) + time '12:00') at time zone 'America/Argentina/Buenos_Aires',
       'f3300000-0000-4000-8000-000000000001', gen_random_uuid()
  from public.invoices i where i.membership_id = :'ms' order by i.period_index;
insert into public.payment_allocations (gym_id, payment_id, invoice_id, amount)
select :'gym', p.id, i.id, 1000
  from public.invoices i
  join lateral (select p.id from public.payments p
                 where p.gym_member_id = :'socia'
                   and (p.paid_at at time zone 'America/Argentina/Buenos_Aires')::date
                       = i.due_date + case when i.period_index = 0 then 5 else -2 end) p on true
 where i.membership_id = :'ms';
select is((select value from private.badge_values(:'socia') where badge = 'punctual'), 3,
  'pago puntual: cuenta las seguidas a tiempo hasta la que se pagó tarde');

-- my_badges y mark_badges_seen.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3300000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select is(jsonb_array_length(public.my_badges(:'gym')->'badges'), 9, 'my_badges trae las nueve insignias');
select is((select (b->>'level')::int from jsonb_array_elements(public.my_badges(:'gym')->'badges') b where b->>'badge' = 'visits'),
  10, 'con su nivel');
select is((select (b->>'next')::int from jsonb_array_elements(public.my_badges(:'gym')->'badges') b where b->>'badge' = 'visits'),
  25, 'y la próxima meta');
select ok(jsonb_array_length(public.my_badges(:'gym')->'unseen') >= 1, 'trae las que no festejó');
select lives_ok(format('select public.mark_badges_seen(%L, array(select (u->>%L)::uuid from jsonb_array_elements(public.my_badges(%L)->%L) u))',
                       :'gym', 'id', :'gym', 'unseen'), 'las marca vistas');
select is(jsonb_array_length(public.my_badges(:'gym')->'unseen'), 0, 'y ya no aparecen para festejar');
select throws_ok(format('select public.mark_badges_seen(%L, %L::uuid[])', :'gym', '{}'), 'P0001', 'INVALID_INPUT',
  'mark_badges_seen pide al menos una');

select set_config('request.jwt.claims', '{"sub":"f3300000-0000-4000-8000-000000000005","aal":"aal1","role":"authenticated"}', true);
select throws_ok(format('select public.my_badges(%L)', :'gym'), 'P0001', 'FORBIDDEN', 'otra persona no ve las insignias');
reset role;

select * from finish();
rollback;
