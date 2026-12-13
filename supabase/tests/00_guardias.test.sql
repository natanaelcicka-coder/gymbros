-- Guardias estructurales de la base (03 §6, tests 4, 5, 8 y 9).
-- Los 58 escenarios de comportamiento están en tools/db/check.mjs (PGlite):
-- se portan a pgTAP cuando haya Docker (H-02) y `supabase test db` pueda correr.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(24);

-- 9. Toda tabla de public tiene RLS activa.
select is(
  (select count(*)::int from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'todas las tablas de public tienen RLS');

-- 1. Toda política de lectura de una tabla con gym_id filtra por pertenencia: staff o socio de ese gimnasio,
-- ficha propia o fila propia. No depende de datos: frena un `using (true)` aunque la tabla esté vacía.
select is(
  (select array_agg(c.relname || '.' || p.polname) from pg_policy p
   join pg_class c on c.oid = p.polrelid
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and p.polcmd in ('r', '*')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped)
     -- Una política sin USING deja ver todo: cuenta como `true`.
     and coalesce(pg_get_expr(p.polqual, p.polrelid), 'true') !~
       'private\.(has_gym_role|is_gym_staff|is_linked_member)\(gym_id[,)]|private\.owns_gym_member\(|user_id = (\( SELECT )?auth\.uid\(\)'),
  null, 'toda política de lectura de una tabla con gym_id filtra por pertenencia');

-- 9. Toda security definer tiene search_path fijo.
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  0, 'toda security definer fija search_path');

-- 4. authenticated no puede escribir directo en las tablas de negocio.
select ok(not has_table_privilege('authenticated', 'public.gym_members', 'INSERT'), 'sin INSERT en gym_members');
select ok(not has_table_privilege('authenticated', 'public.gym_members', 'UPDATE'), 'sin UPDATE en gym_members');
select ok(not has_table_privilege('authenticated', 'public.gym_members', 'DELETE'), 'sin DELETE en gym_members');
select ok(not has_table_privilege('authenticated', 'public.payments', 'INSERT'), 'sin INSERT en payments');
select ok(not has_table_privilege('authenticated', 'public.invoices', 'UPDATE'), 'sin UPDATE en invoices');
select ok(not has_table_privilege('authenticated', 'public.audit_logs', 'DELETE'), 'sin DELETE en audit_logs');

-- 5. Las funciones de servicio y las tareas programadas no las ejecuta un usuario.
select ok(not has_function_privilege('authenticated', 'public.svc_claim_deliveries(integer)', 'EXECUTE'),
  'authenticated no ejecuta svc_*');
select ok(not has_function_privilege('authenticated', 'private.job_emit_invoices()', 'EXECUTE'),
  'authenticated no ejecuta private.job_*');

-- 8. Ninguna función admin_* toca tablas del dinero de los socios.
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'admin\_%'
     and p.prosrc ~* '(public\.(payments|payment_voids|payment_allocations|invoices|invoice_adjustments|invoice_balances|member_credits|gym_plan_prices|owner_report_runs|cash_alerts|report_summary|revenue_projection|chain_report)|private\.(gym_report|revenue_projection_core))\M'),
  0, 'admin_* no lee el dinero de los socios');

-- 8. El payload de los avisos puede llevar montos (informe al dueño): ninguna admin_* lo menciona.
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'admin\_%' and p.prosrc ~* '\mpayload\M'),
  0, 'admin_* no lee el payload de los avisos');

-- 8. Las medidas corporales son de la persona: ninguna admin_* menciona public.body_*.
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'admin\_%' and p.prosrc ~* 'public\.body_\w+'),
  0, 'admin_* no lee las medidas corporales');
-- Ni muestra quién usa la función: la Auditoría deja afuera las acciones body.% (el comportamiento se prueba en 27).
select ok(
  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'admin_audit_search' and p.prosrc like $$%not like 'body.\%'%$$),
  'admin_audit_search deja afuera las acciones body.%');

-- 3. El MFA se exige en la base: private.is_aal2() mira el claim aal; staff_mfa_ok lo usa (con los
-- 14 días de gracia del staff) y assert_gym_role pasa por staff_mfa_ok; has_gym_role e is_gym_staff llevan la misma
-- regla incrustada (20261126000004) y supabase/tests/25 las compara contra staff_mfa_ok.
select ok(
  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'private' and p.proname = 'is_aal2' and p.prosrc like '%aal2%'),
  'is_aal2 exige el claim aal2');
select ok(
  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'private' and p.proname = 'staff_mfa_ok'
            and p.prosrc like '%is_aal2%' and p.prosrc like '%user_has_verified_mfa%' and p.prosrc like '%14 days%'),
  'staff_mfa_ok exige aal2 salvo en los 14 días de gracia sin factor');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('has_gym_role', 'is_gym_staff')
      and p.prosrc like '%aal2%' and p.prosrc like '%14 days%' and p.prosrc like '%mfa_activations%'),
  2, 'has_gym_role e is_gym_staff exigen aal2 salvo en los 14 días de gracia sin factor');
select ok(
  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'private' and p.proname = 'assert_gym_role' and p.prosrc like '%staff_mfa_ok%'),
  'assert_gym_role pasa por staff_mfa_ok');

-- 8b. Toda función admin_* pasa por assert_platform_role y exige aal2 (T23).
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'admin\_%'
     and p.prosrc not like '%assert_platform_role%'),
  0, 'toda admin_* valida el rol de plataforma');

-- El aal2 lo exige assert_platform_role por dentro: alcanza con verificarlo ahí.
select ok(
  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'private' and p.proname = 'assert_platform_role' and p.prosrc like '%is_aal2%'),
  'assert_platform_role exige aal2');

-- 4b. anon no puede ejecutar ninguna función admin_*.
select is(
  (select count(*)::int from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'admin\_%'
     and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, 'anon no ejecuta admin_*');

-- 4c. anon sin privilegios en tablas ni vistas de public (P2-02): los privilegios por defecto se los
-- darían, y lo único que lo evita es que cada migración termine con apply_grants().
select is(
  (select array_agg(c.relname::text order by 1) from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
     and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  null, 'anon no tiene privilegios en tablas ni vistas de public');

-- 4d. anon no ejecuta ninguna función de public ni de private, salvo la lista de apply_grants
-- (check_gym_handle para /empezar y las vistas previas de /j/ e /i/ antes de crear la cuenta).
select is(
  (select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prokind = 'f'
     and has_function_privilege('anon', p.oid, 'EXECUTE')),
  array['public.check_gym_handle', 'public.preview_join_link', 'public.preview_member_invite'],
  'anon solo ejecuta la lista de apply_grants');

select * from finish();
rollback;
