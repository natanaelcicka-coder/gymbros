-- Tests obligatorios de 03 §6 sobre Postgres real: 1 (B no lee ni escribe nada de A, cada tabla y
-- cada RPC), 2 (el socio solo ve lo suyo), 3 (sin aal2 no ve nada), 4 y 5 (sin escrituras directas
-- ni svc_/job_). Los recorridos son genéricos: una RPC nueva queda cubierta sola, y una tabla nueva con
-- gym_id obliga a sembrarle una fila de A (el control lo exige).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(36);

-- Esquema auxiliar (se descarta con el rollback). Las funciones son invoker: corren con el RLS del rol activo.
create schema tap;
grant usage on schema tap to authenticated;

create function tap.act(p_user uuid, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'aal', p_aal, 'role', 'authenticated')::text, true);
$$;

-- Tablas de public con gym_id donde el rol activo ve al menos una fila del gimnasio dado.
create function tap.visible_tables(p_gym uuid) returns text[] language plpgsql as $$
declare t text; n int; seen text[] := '{}';
begin
  for t in
    select c.table_name from information_schema.columns c
      join pg_class k on k.relname = c.table_name and k.relkind = 'r'
      join pg_namespace s on s.oid = k.relnamespace and s.nspname = 'public'
     where c.table_schema = 'public' and c.column_name = 'gym_id'
     order by 1
  loop
    execute format('select count(*) from public.%I where gym_id = $1', t) into n using p_gym;
    if n > 0 then seen := seen || t; end if;
  end loop;
  return seen;
end $$;

-- RPC de public con primer argumento p_gym_id que, llamadas con ese gimnasio y el resto en null,
-- no cortan con un error que matchee p_expected (o sea: dejan pasar o validan antes de autorizar).
create function tap.rpcs_letting_in(p_gym uuid, p_expected text) returns text[] language plpgsql as $$
declare f record; leaked text[] := '{}';
begin
  for f in
    select p.proname,
           (select string_agg(', null::' || format_type(t, null), '' order by ord)
              from unnest(p.proargtypes::oid[]) with ordinality a(t, ord) where ord > 1) as rest
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.proargnames[1] = 'p_gym_id'
     order by 1
  loop
    begin
      execute format('select public.%I(%L::uuid%s)', f.proname, p_gym, coalesce(f.rest, ''));
      leaked := leaked || (f.proname || ': sin error');
    exception when others then
      if sqlerrm !~ p_expected then leaked := leaked || (f.proname || ': ' || sqlerrm); end if;
    end;
  end loop;
  return leaked;
end $$;
-- Tablas de public "por usuario" (user_id y sin gym_id obligatorio) donde el rol activo ve filas
-- ajenas (p_own = false) o propias (p_own = true).
create function tap.user_tables(p_own boolean) returns text[] language plpgsql as $$
declare t text; n int; seen text[] := '{}';
begin
  for t in
    select k.relname from pg_class k
      join pg_namespace s on s.oid = k.relnamespace and s.nspname = 'public'
     where k.relkind = 'r'
       and exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'user_id' and not a.attisdropped)
       and not exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'gym_id' and a.attnotnull and not a.attisdropped)
     order by 1
  loop
    execute format('select count(*) from public.%I where (user_id = auth.uid()) = $1', t) into n using p_own;
    if n > 0 then seen := seen || t; end if;
  end loop;
  return seen;
end $$;
grant execute on all functions in schema tap to authenticated;

-- Datos: dueño A y dueño B, cada uno con su gimnasio; un usuario socio con ficha en A y en B.
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('a0000000-0000-4000-8000-000000000001', 'a@tap.test', now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-000000000001', 'b@tap.test', now(), 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-000000000001', 'socio@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000001', 'profe@tap.test', now(), 'authenticated', 'authenticated'),
  ('e0000000-0000-4000-8000-000000000001', 'recepcion@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal1');
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select public.create_gym('Tap A', 'tap-a', 'Central') as gym_a \gset
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal1');
select public.upsert_my_profile('Beto', true, 't1', 'p1');
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal2');
select public.create_gym('Tap B', 'tap-b', 'Central') as gym_b \gset
reset role;

-- Plan y fichas como postgres, para ir directo al caso.
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym_a', 'Mensual', 'month', 1)
returning id as plan_a \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym_a', :'plan_a', 30000, current_date - 60);
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_a', 'c0000000-0000-4000-8000-000000000001', 'Socio Uno', 'manual', 'active') returning id as own_a \gset
insert into public.gym_members (gym_id, display_name, source, status)
values (:'gym_a', 'Socio Dos', 'manual', 'active') returning id as other_a \gset
insert into public.gym_members (gym_id, user_id, display_name, source, status)
values (:'gym_b', 'c0000000-0000-4000-8000-000000000001', 'Socio en B', 'manual', 'active') returning id as own_b \gset
select id as branch_a from public.gym_branches where gym_id = :'gym_a' \gset

-- Un entrenador y un recepcionista en A, y un apto del socio.
insert into public.gym_staff (gym_id, user_id, role) values
  (:'gym_a', 'd0000000-0000-4000-8000-000000000001', 'trainer'),
  (:'gym_a', 'e0000000-0000-4000-8000-000000000001', 'reception');
insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by)
values (:'gym_a', :'own_a', current_date + 30, 'a0000000-0000-4000-8000-000000000001');

-- Una fila de Ana y otra del socio en cada tabla que se filtra por user_id.
insert into public.profiles (user_id, display_name)
values ('c0000000-0000-4000-8000-000000000001', 'Socio') on conflict do nothing;
insert into public.notification_preferences (user_id)
select unnest(array['a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001']::uuid[])
on conflict do nothing;
insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint) values
  ('a0000000-0000-4000-8000-000000000001', 'phone', 'v1:tap', repeat('a', 64), '1111'),
  ('c0000000-0000-4000-8000-000000000001', 'phone', 'v1:tap', repeat('c', 64), '2222');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret) values
  ('a0000000-0000-4000-8000-000000000001', 'https://push.tap.test/a', 'k', 's'),
  ('c0000000-0000-4000-8000-000000000001', 'https://push.tap.test/c', 'k', 's');
insert into public.notifications (user_id, gym_id, template, dedupe_key) values
  ('a0000000-0000-4000-8000-000000000001', null, 'tap.v1', 'tap:a'),
  ('c0000000-0000-4000-8000-000000000001', :'gym_a', 'tap.v1', 'tap:c');
insert into public.body_profiles (user_id, sex) values
  ('a0000000-0000-4000-8000-000000000001', 'female'), ('c0000000-0000-4000-8000-000000000001', 'male');
insert into public.body_measurements (user_id, measured_on, payload_encrypted) values
  ('a0000000-0000-4000-8000-000000000001', current_date, 'v1:tap'), ('c0000000-0000-4000-8000-000000000001', current_date, 'v1:tap');
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status)
select :'gym_a', b.id, m.id, 'manual', 'green'
  from public.gym_branches b cross join (values (:'own_a'::uuid), (:'other_a'::uuid)) m(id)
 where b.gym_id = :'gym_a';
insert into public.member_badges (gym_id, gym_member_id, badge, level) values (:'gym_a', :'own_a', 'visits', 1);

-- Membresías (emiten la cuota) y un pago por socio, con las RPC del dueño A.
set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select public.create_membership(:'gym_a', :'own_a', :'plan_a', current_date);
select public.create_membership(:'gym_a', :'other_a', :'plan_a', current_date);
select public.register_payment(:'gym_a', :'own_a', 1000, 'cash', now(), gen_random_uuid());
select public.register_payment(:'gym_a', :'other_a', 1000, 'cash', now(), gen_random_uuid());
reset role;

-- Una fila de A en cada tabla con gym_id que el escenario de arriba no toca: sin fila, el barrido de B pasa de vacío.
\set ana a0000000-0000-4000-8000-000000000001
select organization_id as org_a from public.gyms where id = :'gym_a' \gset
select id as inv_a from public.invoices where gym_id = :'gym_a' and gym_member_id = :'other_a' \gset
select id as pay_a from public.payments where gym_id = :'gym_a' and gym_member_id = :'other_a' \gset
insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount) values (:'gym_a', :'inv_a', 'correction', 100);
insert into public.payment_voids (payment_id, gym_id, reason, voided_by) values (:'pay_a', :'gym_a', 'cargado por error', :'ana');
insert into public.gym_join_links (gym_id, token_sha256, created_by) values (:'gym_a', encode(sha256('tap:link'), 'hex'), :'ana');
insert into public.gym_join_requests (gym_id, user_id, display_name)
values (:'gym_a', 'c0000000-0000-4000-8000-000000000001', 'Socio Uno');
insert into public.gym_member_invites (gym_id, gym_member_id, token_sha256, expires_at, created_by)
values (:'gym_a', :'other_a', encode(sha256('tap:socio'), 'hex'), now() + interval '1 day', :'ana');
insert into public.gym_staff_invites (gym_id, role, email_sha256, email_hint, token_sha256, expires_at, created_by)
values (:'gym_a', 'trainer', encode(sha256('tap:email'), 'hex'), 'n***@tap.test', encode(sha256('tap:staff'), 'hex'),
        now() + interval '1 day', :'ana');
insert into public.member_imports (gym_id, created_by) values (:'gym_a', :'ana');
insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, issued_by)
select :'gym_a', s.plan_code, current_date, current_date + 30, current_date + 10, 1000, :'ana'
  from public.gym_saas_subscriptions s where s.gym_id = :'gym_a'
returning id as sinv_a \gset
insert into public.saas_payments (saas_invoice_id, gym_id, amount, method, paid_at, registered_by, idempotency_key)
values (:'sinv_a', :'gym_a', 1000, 'transfer', now(), :'ana', gen_random_uuid());
insert into public.usage_snapshots (gym_id, snapshot_date, active_members, staff_count, branch_count, checkins_7d)
values (:'gym_a', current_date, 2, 3, 1, 2);
insert into public.owner_report_settings (gym_id) values (:'gym_a');
insert into public.owner_report_optouts (gym_id, user_id) values (:'gym_a', :'ana');
insert into public.owner_report_runs (gym_id, frequency, period_start, period_end, figures)
values (:'gym_a', 'weekly', current_date - 7, current_date - 1, '{}');
insert into public.gym_cash_alert_settings (gym_id) values (:'gym_a');
insert into public.cash_alerts (gym_id, kind, source_id, metric, threshold) values (:'gym_a', 'late_void', :'pay_a', 1, 1);
insert into public.gym_auto_rules (gym_id, rule, days, message) values (:'gym_a', 'welcome', 3, 'Bienvenido al gimnasio');
insert into public.auto_notice_log (gym_id, gym_member_id, rule, sent_on) values (:'gym_a', :'other_a', 'welcome', current_date);
insert into public.promo_codes (code, kind, plan_code, free_days, created_by)
select 'TAP-AISLAMIENTO', 'free_days', s.plan_code, 30, :'ana' from public.gym_saas_subscriptions s where s.gym_id = :'gym_a'
returning id as promo_a \gset
insert into public.promo_redemptions (promo_code_id, gym_id, redeemed_by) values (:'promo_a', :'gym_a', :'ana');
insert into public.roadmap_options (title, created_by) values ('Opción tap', :'ana') returning id as option_a \gset
insert into public.roadmap_votes (gym_id, option_id, quarter, voted_by) values (:'gym_a', :'option_a', '2026-Q4', :'ana');

-- Control: A ve sus propios datos (si no, los tests de abajo pasarían de vacíos). La lista es exacta.
set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.visible_tables(:'gym_a'),
  '{auto_notice_log,cash_alerts,checkins,gym_auto_rules,gym_branches,gym_cash_alert_settings,gym_join_links,
    gym_join_requests,gym_member_invites,gym_members,gym_plan_prices,gym_plans,gym_saas_subscriptions,gym_settings,
    gym_staff,gym_staff_invites,invoice_adjustments,invoices,medical_clearances,member_badges,member_imports,memberships,
    owner_report_optouts,owner_report_runs,owner_report_settings,payment_allocations,payment_voids,payments,
    promo_redemptions,roadmap_votes,saas_invoices,saas_payments,usage_snapshots}'::text[],
  'A ve una fila suya en cada tabla de su gimnasio');
select is((select count(*)::int from public.gyms where id = :'gym_a')
        + (select count(*)::int from public.organizations where id = :'org_a'), 2, 'y su gimnasio y su organización');
-- Una tabla nueva con gym_id y política de lectura tiene que sumar su fila arriba: si no, falla acá.
-- notifications queda afuera: se lee por usuario y la cubre tap.user_tables.
select is(
  array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'notifications'
           and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped)
           and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('r', '*'))
        except select unnest(tap.visible_tables(:'gym_a')) order by 1),
  '{}'::text[], 'toda tabla con gym_id y política de lectura tiene una fila de A que A ve');

-- 1. B no lee ninguna tabla de A ni pasa por ninguna RPC de A.
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.visible_tables(:'gym_a'), '{}'::text[], 'B no ve filas de A en ninguna tabla');
-- gyms y organizations no tienen gym_id: el barrido no las recorre.
select is((select count(*)::int from public.gyms where id = :'gym_a'), 0, 'B no ve el gimnasio de A');
select is((select count(*)::int from public.organizations where id = :'org_a'), 0, 'ni la organización de A');
select is(tap.rpcs_letting_in(:'gym_a', 'FORBIDDEN|NOT_FOUND'), '{}'::text[], 'toda RPC de A le responde FORBIDDEN a B');

-- 3. A sin aal2, ya fuera de los 14 días de gracia, no ve nada de su propio gimnasio ni pasa por sus RPC.
reset role;
update public.gym_staff set created_at = now() - interval '15 days'
 where gym_id = :'gym_a' and user_id = 'a0000000-0000-4000-8000-000000000001';
set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal1');
-- Su propia fila de gym_staff sí: la app la usa para saber que tiene que pedirle el segundo factor.
-- Y su baja del informe, que es una preferencia suya como usuario (la política mira user_id, no el rol).
select is(tap.visible_tables(:'gym_a'), '{gym_staff,owner_report_optouts}'::text[],
  'A sin MFA solo ve su fila de staff y su baja del informe');
select is((select count(*)::int from public.gym_staff where user_id is distinct from auth.uid()), 0, 'y ninguna fila de staff ajena');
select is(tap.rpcs_letting_in(:'gym_a', 'MFA_REQUIRED|FORBIDDEN|NOT_FOUND'), '{}'::text[], 'A sin MFA no pasa por ninguna RPC');

-- 2. El socio ve sus fichas, cuotas, pagos y check-ins, y nada de los demás.
select tap.act('c0000000-0000-4000-8000-000000000001', 'aal1');
select is((select count(*)::int from public.gym_members where user_id is distinct from auth.uid()), 0, 'el socio no ve fichas ajenas');
select is((select count(*)::int from public.gym_members), 2, 'el socio ve sus dos fichas');
select results_eq(
  $$ select gym_member_id from public.invoices group by 1 $$,
  format('values (%L::uuid)', :'own_a'), 'el socio ve solo sus cuotas');
select results_eq(
  $$ select gym_member_id from public.payments group by 1 $$,
  format('values (%L::uuid)', :'own_a'), 'el socio ve solo sus pagos');
select results_eq(
  $$ select gym_member_id from public.checkins group by 1 $$,
  format('values (%L::uuid)', :'own_a'), 'el socio ve solo sus check-ins');
reset role;

-- 2b. Tablas por user_id (P2-02): cada uno ve lo suyo y nada de otro usuario.
select tap.act('c0000000-0000-4000-8000-000000000001', 'aal1');
select ok(tap.user_tables(false) @> '{body_measurements,body_profiles,notification_preferences,notifications,profiles,push_subscriptions,user_contacts}'::text[],
  'control: hay filas de otros usuarios en las tablas por user_id');
set local role authenticated;
select is(tap.user_tables(false), '{}'::text[], 'el socio no ve filas de otro usuario en las tablas por user_id');
select is(tap.user_tables(true), '{body_measurements,body_profiles,notification_preferences,notifications,profiles,push_subscriptions,user_contacts}'::text[],
  'el socio ve su perfil, su contacto, sus avisos, su push, sus preferencias y sus medidas');
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.user_tables(false), '{}'::text[], 'el dueño de B tampoco ve filas de otro usuario');
-- El staff del mismo gimnasio tampoco: una política que abra por gym_id (avisos del socio) se nota acá.
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.user_tables(false), '{}'::text[], 'el dueño de A no ve avisos, contacto, push ni medidas de su socio');

-- 1b. Roles dentro del gimnasio: el entrenador no ve plata ni aptos; recepción ve plata pero no aptos.
select tap.act('d0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.visible_tables(:'gym_a'), '{checkins,gym_branches,gym_members,gym_plan_prices,gym_plans,gym_settings,gym_staff,member_badges}'::text[],
  'el entrenador ve exactamente fichas, check-ins y la configuración del gimnasio');
select is(
  array(select unnest(tap.visible_tables(:'gym_a'))
        intersect select unnest('{invoices,invoice_adjustments,payments,payment_allocations,payment_voids,memberships,medical_clearances}'::text[]) order by 1),
  '{}'::text[], 'el entrenador no ve cuotas, ajustes, pagos, anulaciones, membresías ni aptos');
select is((select count(*)::int from public.invoice_balances where gym_id = :'gym_a'), 0, 'ni los saldos de las cuotas');
select tap.act('e0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.visible_tables(:'gym_a'),
  '{auto_notice_log,checkins,gym_branches,gym_join_links,gym_join_requests,gym_member_invites,gym_members,gym_plan_prices,gym_plans,gym_settings,gym_staff,invoice_adjustments,invoices,member_badges,member_imports,memberships,payment_allocations,payment_voids,payments}'::text[],
  'recepción ve exactamente lo operativo: cuotas y pagos sí, aptos y facturación de GymBrOS no');
select ok(not 'medical_clearances' = any (tap.visible_tables(:'gym_a')), 'recepción no ve los aptos');
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select ok('medical_clearances' = any (tap.visible_tables(:'gym_a')), 'el dueño sí ve los aptos');

-- 1c. RPC que reciben la sucursal en vez de p_gym_id: con una sucursal de A, a B le responden FORBIDDEN.
select lives_ok(format('select public.issue_checkin_token(%L)', :'branch_a'), 'control: A emite el QR de su sucursal');
select is((select count(*)::int from public.recent_checkins(:'branch_a', now() - interval '5 minutes')), 2,
  'control: A ve los check-ins de su sucursal');
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal2');
select throws_ok(format('select public.issue_checkin_token(%L)', :'branch_a'), 'P0001', 'FORBIDDEN',
  'B no emite el QR de una sucursal de A');
select throws_ok(format('select * from public.recent_checkins(%L, now() - interval ''5 minutes'')', :'branch_a'), 'P0001', 'FORBIDDEN',
  'B no ve los check-ins de una sucursal de A');
select throws_ok(format('select public.update_branch(%L, ''Tomada'', null, true)', :'branch_a'), 'P0001', 'FORBIDDEN',
  'B no edita una sucursal de A');
select throws_ok(format('select public.checkin_manual(%L, %L, %L)', :'gym_b', :'own_b', :'branch_a'), 'P0001', 'NOT_FOUND',
  'B no registra un ingreso de su socio en una sucursal de A');
select is((select count(*)::int from public.gym_branches where id = :'branch_a'), 0, 'y B ni siquiera ve la sucursal de A');
reset role;

-- 4. Ningún cliente escribe directo en ninguna tabla de public.
select is(
  (select array_agg(c.relname::text order by 1) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and (has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
        or has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE'))),
  null, 'authenticated y anon no escriben directo en ninguna tabla');

-- 5. Ningún cliente ejecuta svc_* ni private.job_*.
select is(
  (select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ((n.nspname = 'public' and p.proname like 'svc\_%') or (n.nspname = 'private' and p.proname like 'job\_%'))
      and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
  null, 'authenticated y anon no ejecutan svc_* ni private.job_*');

-- 6. De private, los clientes solo ejecutan los helpers que usan las políticas RLS.
select is(
  (select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.prokind = 'f'
      and p.proname not in ('has_gym_role', 'is_gym_staff', 'is_linked_member', 'owns_gym_member',
                            'can_view_avatar', 'is_platform_superadmin', 'try_uuid')
      and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
  null, 'authenticated y anon no ejecutan los helpers de private que escriben');

select * from finish();
rollback;
