-- Tests obligatorios de 03 §6 sobre Postgres real: 1 (B no lee ni escribe nada de A, cada tabla y
-- cada RPC), 2 (el socio solo ve lo suyo), 3 (sin aal2 no ve nada), 4 y 5 (sin escrituras directas
-- ni svc_/job_). Los recorridos son genéricos: una tabla o RPC nueva queda cubierta sola.
begin;
select plan(14);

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
grant execute on all functions in schema tap to authenticated;

-- Datos: dueño A y dueño B, cada uno con su gimnasio; un usuario socio con ficha en A y en B.
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('a0000000-0000-4000-8000-000000000001', 'a@tap.test', now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-000000000001', 'b@tap.test', now(), 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-000000000001', 'socio@tap.test', now(), 'authenticated', 'authenticated');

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
values (:'gym_b', 'c0000000-0000-4000-8000-000000000001', 'Socio en B', 'manual', 'active');
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status)
select :'gym_a', b.id, m.id, 'manual', 'green'
  from public.gym_branches b cross join (values (:'own_a'::uuid), (:'other_a'::uuid)) m(id)
 where b.gym_id = :'gym_a';

-- Membresías (emiten la cuota) y un pago por socio, con las RPC del dueño A.
set local role authenticated;
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal2');
select public.create_membership(:'gym_a', :'own_a', :'plan_a', current_date);
select public.create_membership(:'gym_a', :'other_a', :'plan_a', current_date);
select public.register_payment(:'gym_a', :'own_a', 1000, 'cash', now(), gen_random_uuid());
select public.register_payment(:'gym_a', :'other_a', 1000, 'cash', now(), gen_random_uuid());

-- Control: A ve sus propios datos (si no, los tests de abajo pasarían de vacíos).
select ok(cardinality(tap.visible_tables(:'gym_a')) >= 8, 'A ve las tablas de su gimnasio');

-- 1. B no lee ninguna tabla de A ni pasa por ninguna RPC de A.
select tap.act('b0000000-0000-4000-8000-000000000001', 'aal2');
select is(tap.visible_tables(:'gym_a'), '{}'::text[], 'B no ve filas de A en ninguna tabla');
select is(tap.rpcs_letting_in(:'gym_a', 'FORBIDDEN|NOT_FOUND'), '{}'::text[], 'toda RPC de A le responde FORBIDDEN a B');

-- 3. A sin aal2 no ve nada de su propio gimnasio ni pasa por sus RPC.
select tap.act('a0000000-0000-4000-8000-000000000001', 'aal1');
-- Su propia fila de gym_staff sí: la app la usa para saber que tiene que pedirle el segundo factor.
select is(tap.visible_tables(:'gym_a'), '{gym_staff}'::text[], 'A sin MFA solo ve su fila de staff');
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
