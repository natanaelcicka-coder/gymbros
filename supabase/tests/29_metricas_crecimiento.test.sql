-- Métricas de crecimiento (20261201000001): admin_growth arma series por mes y por semana en hora argentina,
-- para toda la plataforma o un gimnasio. Solo conteos y la plata de GymBrOS. La historia se siembra moviendo fechas.
begin;
-- La sesión en UTC a propósito: los cortes tienen que salir en hora argentina igual.
set timezone = 'UTC';
select plan(26);

insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('d0000000-0000-4000-8000-000000000' || n)::uuid, 'metricas-' || n || '@tap.test', now(), 'authenticated', 'authenticated'
  from generate_series(291, 294) n;
insert into public.platform_staff (user_id, role) values
  ('d0000000-0000-4000-8000-000000000292', 'superadmin'),
  ('d0000000-0000-4000-8000-000000000293', 'readonly');

\set owner  '{"sub":"d0000000-0000-4000-8000-000000000291","aal":"aal2","role":"authenticated"}'
\set sup    '{"sub":"d0000000-0000-4000-8000-000000000292","aal":"aal2","role":"authenticated"}'
\set sup1   '{"sub":"d0000000-0000-4000-8000-000000000292","aal":"aal1","role":"authenticated"}'
\set ro     '{"sub":"d0000000-0000-4000-8000-000000000293","aal":"aal2","role":"authenticated"}'
\set owner2 '{"sub":"d0000000-0000-4000-8000-000000000294","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select public.create_gym('Tap Metricas', 'tap-metricas', 'Central') as gyma \gset
select set_config('request.jwt.claims', :'owner2', true);
select public.upsert_my_profile('Dueño', true, 't1', 'p1');
select public.create_gym('Tap Metricas B', 'tap-metricas-b', 'Central') as gymb \gset
reset role;

-- Mes y semana actuales en hora argentina, y dos para atrás.
select date_trunc('month', (now() at time zone 'America/Argentina/Buenos_Aires')::date::timestamp)::date as m0 \gset
select (:'m0'::date - interval '1 month')::date as m1, (:'m0'::date - interval '2 months')::date as m2,
       (:'m0'::date - interval '3 months')::date as m3, (:'m0'::date - interval '11 months')::date as m11 \gset
select date_trunc('week', (now() at time zone 'America/Argentina/Buenos_Aires')::date::timestamp)::date as w0 \gset
select :'w0'::date - 7 as w1, :'w0'::date - 14 as w2 \gset
\set ar '''America/Argentina/Buenos_Aires'''

-- El gimnasio A se dio de alta hace dos meses.
update public.gyms set created_at = (:'m2'::date + 9 + time '12:00') at time zone :ar where id = :'gyma';

-- Socios de A: dos hace dos meses, uno a las 23:59 del último día del mes pasado (en UTC ya es este mes) y uno hoy.
insert into public.gym_members (gym_id, display_name, source, created_at) values
  (:'gyma', 'Uno', 'manual', (:'m2'::date + 3 + time '10:00') at time zone :ar),
  (:'gyma', 'Dos', 'manual', (:'m2'::date + 4 + time '10:00') at time zone :ar),
  (:'gyma', 'Tres', 'manual', (:'m0'::date - 1 + time '23:59') at time zone :ar),
  (:'gyma', 'Cuatro', 'manual', now()),
  (:'gymb', 'Otro', 'manual', now());

-- Check-ins: dos de A hace dos semanas (miércoles), uno de A y uno de B esta semana.
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
select m.gym_id, b.id, m.id, 'manual', 'green', t.at
  from (values ('Uno', (:'w2'::date + 2 + time '09:00') at time zone :ar),
               ('Dos', (:'w2'::date + 2 + time '19:00') at time zone :ar),
               ('Cuatro', now()),
               ('Otro', now())) t(name, at)
  join public.gym_members m on m.display_name = t.name and m.gym_id in (:'gyma', :'gymb')
  join public.gym_branches b on b.gym_id = m.gym_id;

-- Fotos diarias: A el lunes (5) y el viernes (7) de hace dos semanas; B el viernes (3). La semana pasada, ninguna.
insert into public.usage_snapshots (gym_id, snapshot_date, active_members, staff_count, branch_count, checkins_7d) values
  (:'gyma', :'w2'::date, 5, 1, 1, 0),
  (:'gyma', :'w2'::date + 4, 7, 1, 1, 2),
  (:'gymb', :'w2'::date + 4, 3, 1, 1, 0);

-- Facturas SaaS de A: una de hace dos meses y una anulada del mes pasado; un pago parcial hace dos meses.
insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, issued_by, voided_at, void_reason)
values
  (:'gyma', 'free', :'m2', :'m1', :'m2'::date + 10, 1000, 'd0000000-0000-4000-8000-000000000292', null, null),
  (:'gyma', 'free', :'m1', :'m0', :'m1'::date + 10, 500, 'd0000000-0000-4000-8000-000000000292', now(), 'tap');
insert into public.saas_payments (saas_invoice_id, gym_id, amount, method, paid_at, registered_by, idempotency_key)
select i.id, i.gym_id, 600.50, 'transfer', (:'m2'::date + 12 + time '15:00') at time zone :ar,
       'd0000000-0000-4000-8000-000000000292', gen_random_uuid()
  from public.saas_invoices i where i.gym_id = :'gyma' and i.period_start = :'m2';

-- 1. Permisos.
select ok(not has_function_privilege('anon', 'public.admin_growth(uuid)', 'EXECUTE'), 'anon no ejecuta admin_growth');
set local role authenticated;
select set_config('request.jwt.claims', :'owner', true);
select throws_ok($$ select public.admin_growth() $$, 'P0001', 'FORBIDDEN', 'una dueña no ve las métricas de la plataforma');
select set_config('request.jwt.claims', :'sup1', true);
select throws_ok($$ select public.admin_growth() $$, 'P0001', 'MFA_REQUIRED', 'sin segundo factor no hay métricas');
select set_config('request.jwt.claims', :'ro', true);
select lives_ok($$ select public.admin_growth() $$, 'solo lectura ve las métricas');
select set_config('request.jwt.claims', :'sup', true);
select throws_ok($$ select public.admin_growth(gen_random_uuid()) $$, 'P0001', 'NOT_FOUND', 'un gimnasio que no existe');

select public.admin_growth(:'gyma') as ga, public.admin_growth(:'gymb') as gb, public.admin_growth() as gall \gset
reset role;

-- 2. Forma: 12 meses y 12 semanas, del más viejo al actual.
select is(jsonb_array_length(:'ga'::jsonb -> 'months'), 12, '12 meses');
select is(jsonb_array_length(:'ga'::jsonb -> 'weeks'), 12, '12 semanas');
select is(:'ga'::jsonb -> 'months' -> 0 ->> 'month', :'m11', 'arranca 11 meses atrás');
select is(:'ga'::jsonb -> 'months' -> -1 ->> 'month', :'m0', 'termina en el mes actual');
select is(:'ga'::jsonb -> 'weeks' -> -1 ->> 'week', :'w0', 'termina en la semana actual (lunes)');

-- Un mes o una semana de una serie, por fecha.
create function pg_temp.at(p jsonb, p_key text, p_date text) returns jsonb language sql as
  $$ select e from jsonb_array_elements(p -> (p_key || 's')) e where e ->> p_key = p_date $$;

-- 3. Gimnasios: el alta en su mes y el acumulado desde ahí.
select is((pg_temp.at(:'ga', 'month', :'m2') ->> 'new_gyms')::int, 1, 'el alta cae en su mes');
select is((pg_temp.at(:'ga', 'month', :'m3') ->> 'total_gyms')::int, 0, 'antes del alta, ninguno');
select is((pg_temp.at(:'ga', 'month', :'m0') ->> 'total_gyms')::int, 1, 'el acumulado sigue después del alta');
select is((pg_temp.at(:'ga', 'month', :'m0') ->> 'new_gyms')::int, 0, 'este mes A no es alta');

-- 4. Socios nuevos, con el corte de mes en hora argentina.
select is((pg_temp.at(:'ga', 'month', :'m2') ->> 'new_members')::int, 2, 'dos socios hace dos meses');
select is((pg_temp.at(:'ga', 'month', :'m1') ->> 'new_members')::int, 1, 'las 23:59 del último día cuentan en ese mes');
select is((pg_temp.at(:'ga', 'month', :'m0') ->> 'new_members')::int, 1, 'el socio de hoy, en el mes actual');

-- 5. Plata de GymBrOS: texto con dos decimales; la factura anulada no suma.
select is(pg_temp.at(:'ga', 'month', :'m2') ->> 'billed', '1000.00', 'lo facturado en el mes del período');
select is(pg_temp.at(:'ga', 'month', :'m1') ->> 'billed', '0.00', 'la anulada no cuenta');
select is(pg_temp.at(:'ga', 'month', :'m2') ->> 'collected', '600.50', 'lo cobrado en el mes del pago');
select is(jsonb_typeof(pg_temp.at(:'ga', 'month', :'m2') -> 'billed'), 'string', 'los montos viajan como texto');

-- 6. Semanas: check-ins y la última foto de la semana; sin fotos, null.
select is((pg_temp.at(:'ga', 'week', :'w2') ->> 'checkins')::int, 2, 'dos check-ins hace dos semanas');
select is((pg_temp.at(:'ga', 'week', :'w2') ->> 'active_members')::int, 7, 'vale la última foto de la semana');
select is(pg_temp.at(:'ga', 'week', :'w1') -> 'active_members', 'null'::jsonb, 'semana sin fotos: sin dato, no cero');

-- 7. Filtro por gimnasio y suma de la plataforma.
select is((pg_temp.at(:'gb', 'week', :'w0') ->> 'checkins')::int, 1, 'B ve solo su check-in');
select ok((pg_temp.at(:'gall', 'week', :'w2') ->> 'active_members')::int >= 10, 'la plataforma suma las fotos de A y B');

select * from finish();
rollback;
