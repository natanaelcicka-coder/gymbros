-- Rendimiento de la RLS (20261126000004): has_gym_role e is_gym_staff quedaron en una sola consulta.
-- Son las funciones de las que cuelga toda la separación entre gimnasios, así que la equivalencia se prueba:
-- cada caso compara la función nueva contra la definición anterior (que pasa por private.staff_mfa_ok, la
-- regla que siguen usando assert_gym_role y my_workspaces) y además contra el resultado esperado a mano.
-- Si alguien cambia la regla de MFA en un lugar y no en el otro, este test falla.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(42);

-- Referencia: copia textual de has_gym_role (20261122000004) y de is_gym_staff (20261110000002).
create function private.ref_has_gym_role(p_gym_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select private.staff_mfa_ok(p_gym_id) and exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
      and s.role = any (p_roles)
  );
$$;
create function private.ref_is_gym_staff(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.ref_has_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
$$;

-- Todas las combinaciones para la sesión actual, en un texto legible: por gimnasio (A, B, sin gimnasio),
-- has_gym_role con {owner} {reception} {trainer} {owner,reception} {} null {manager} y, tras la barra, is_gym_staff.
-- 1 = true, 0 = false, n = null (no tiene que aparecer nunca).
create function private.t25_matrix(p_a uuid, p_b uuid, p_ref boolean)
returns text language sql stable as $$
  select string_agg(
    label || ':' || (
      select string_agg(
        case case when p_ref then private.ref_has_gym_role(g, r::text[]) else private.has_gym_role(g, r::text[]) end
          when true then '1' when false then '0' else 'n' end, '' order by ri)
      from unnest(array['{owner}', '{reception}', '{trainer}', '{owner,reception}', '{}', null, '{manager}'])
           with ordinality as rs(r, ri)
    ) || '/' || case case when p_ref then private.ref_is_gym_staff(g) else private.is_gym_staff(g) end
                  when true then '1' when false then '0' else 'n' end,
    ' ' order by gi)
  from unnest(array[p_a, p_b, null::uuid], array['A', 'B', '-']) with ordinality as gs(g, label, gi);
$$;
grant execute on function private.ref_has_gym_role(uuid, text[]), private.ref_is_gym_staff(uuid),
  private.t25_matrix(uuid, uuid, boolean) to authenticated;

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000251', 'rls-dueno@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000252', 'rls-recepcion@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000253', 'rls-con-factor@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000254', 'rls-revocado@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000255', 'rls-otro-gimnasio@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000256', 'rls-sin-gimnasio@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000257', 'rls-justo-14@tap.test', now(), 'authenticated', 'authenticated');

\set dueno1 '{"sub":"d0000000-0000-4000-8000-000000000251","aal":"aal1","role":"authenticated"}'
\set dueno2 '{"sub":"d0000000-0000-4000-8000-000000000251","aal":"aal2","role":"authenticated"}'
\set dueno0 '{"sub":"d0000000-0000-4000-8000-000000000251","role":"authenticated"}'
\set rec1   '{"sub":"d0000000-0000-4000-8000-000000000252","aal":"aal1","role":"authenticated"}'
\set rec2   '{"sub":"d0000000-0000-4000-8000-000000000252","aal":"aal2","role":"authenticated"}'
\set rec0   '{"sub":"d0000000-0000-4000-8000-000000000252","role":"authenticated"}'
\set fac1   '{"sub":"d0000000-0000-4000-8000-000000000253","aal":"aal1","role":"authenticated"}'
\set fac2   '{"sub":"d0000000-0000-4000-8000-000000000253","aal":"aal2","role":"authenticated"}'
\set rev1   '{"sub":"d0000000-0000-4000-8000-000000000254","aal":"aal1","role":"authenticated"}'
\set rev2   '{"sub":"d0000000-0000-4000-8000-000000000254","aal":"aal2","role":"authenticated"}'
\set otro1  '{"sub":"d0000000-0000-4000-8000-000000000255","aal":"aal1","role":"authenticated"}'
\set nadie2 '{"sub":"d0000000-0000-4000-8000-000000000256","aal":"aal2","role":"authenticated"}'
\set j141   '{"sub":"d0000000-0000-4000-8000-000000000257","aal":"aal1","role":"authenticated"}'
\set j142   '{"sub":"d0000000-0000-4000-8000-000000000257","aal":"aal2","role":"authenticated"}'
\set solo2  '{"aal":"aal2","role":"authenticated"}'

\set nada 'A:0000000/0 B:0000000/0 -:0000000/0'

-- Dos gimnasios: A (dueño 251, en gracia) y B (dueño 255, en gracia).
set local role authenticated;
select set_config('request.jwt.claims', :'dueno1', true);
select public.upsert_my_profile('Dueña A', true, 't1', 'p1');
select public.create_gym('Tap Rls A', 'tap-rls-a', 'Central') as a \gset
select set_config('request.jwt.claims', :'otro1', true);
select public.upsert_my_profile('Dueño B', true, 't1', 'p1');
select public.create_gym('Tap Rls B', 'tap-rls-b', 'Central') as b \gset
reset role;

insert into public.gym_staff (gym_id, user_id, role, status, created_at) values
  -- recepción en A con la gracia vencida, y entrenadora en B recién llegada: la gracia es por gimnasio
  (:'a', 'd0000000-0000-4000-8000-000000000252', 'reception', 'active', now() - interval '15 days'),
  (:'b', 'd0000000-0000-4000-8000-000000000252', 'trainer', 'active', now()),
  -- en gracia pero ya activó un factor
  (:'a', 'd0000000-0000-4000-8000-000000000253', 'trainer', 'active', now()),
  -- dueño dado de baja del equipo
  (:'a', 'd0000000-0000-4000-8000-000000000254', 'owner', 'revoked', now()),
  -- el borde: 14 días exactos ya no es gracia
  (:'a', 'd0000000-0000-4000-8000-000000000257', 'trainer', 'active', now() - interval '14 days');
insert into public.mfa_activations (user_id) values ('d0000000-0000-4000-8000-000000000253');
-- Soporte de GymBrOS con aal2 no es staff de ningún gimnasio: estas funciones nunca le abrieron nada.
insert into public.platform_staff (user_id, role) values ('d0000000-0000-4000-8000-000000000256', 'superadmin');

set local role authenticated;

-- 1. Dueño en gracia, sin factor.
select set_config('request.jwt.claims', :'dueno1', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'dueño aal1 en gracia: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:1001000/1 B:0000000/0 -:0000000/0', 'dueño aal1 en gracia: dueño de A y nada de B');
select set_config('request.jwt.claims', :'dueno0', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'dueño sin claim aal: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:1001000/1 B:0000000/0 -:0000000/0', 'dueño sin claim aal: cuenta como aal1');
select set_config('request.jwt.claims', :'dueno2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'dueño aal2: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:1001000/1 B:0000000/0 -:0000000/0', 'dueño aal2: dueño de A y nada de B');

-- 2. Gracia vencida en A y vigente en B, la misma persona.
select set_config('request.jwt.claims', :'rec1', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'gracia vencida en A, vigente en B, aal1: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0000000/0 B:0010000/1 -:0000000/0', 'aal1: nada en A (pasaron 15 días), entrenadora en B');
select set_config('request.jwt.claims', :'rec0', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'gracia vencida sin claim aal: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0000000/0 B:0010000/1 -:0000000/0', 'sin claim aal: nada en A');
select set_config('request.jwt.claims', :'rec2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'gracia vencida, aal2: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0101000/1 B:0010000/1 -:0000000/0', 'aal2: recepción en A, entrenadora en B');

-- 3. En gracia pero con un factor activado: lo tiene que usar.
select set_config('request.jwt.claims', :'fac1', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'factor activado, aal1: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'factor activado, aal1: nada aunque esté en gracia');
select set_config('request.jwt.claims', :'fac2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'factor activado, aal2: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0010000/1 B:0000000/0 -:0000000/0', 'factor activado, aal2: entrenador de A');

-- 4. Staff dado de baja.
select set_config('request.jwt.claims', :'rev1', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'revocado, aal1: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'revocado, aal1: nada');
select set_config('request.jwt.claims', :'rev2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'revocado, aal2: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'revocado, aal2: nada');

-- 5. Staff de otro gimnasio.
select set_config('request.jwt.claims', :'otro1', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'dueño de B: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0000000/0 B:1001000/1 -:0000000/0', 'dueño de B: nada de A');

-- 6. Justo a los 14 días.
select set_config('request.jwt.claims', :'j141', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), '14 días exactos, aal1: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', '14 días exactos, aal1: la gracia ya terminó');
select set_config('request.jwt.claims', :'j142', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), '14 días exactos, aal2: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), 'A:0010000/1 B:0000000/0 -:0000000/0', '14 días exactos, aal2: entrenador de A');

-- 7. Superadmin de GymBrOS con aal2, sin gimnasio.
select set_config('request.jwt.claims', :'nadie2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'superadmin sin gimnasio: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'superadmin sin gimnasio: aal2 solo no abre nada');

-- 8. Sin sesión: sin claims, y un token aal2 sin usuario.
select set_config('request.jwt.claims', '', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'sin sesión: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'sin sesión: nada');
select set_config('request.jwt.claims', :'solo2', true);
select is(private.t25_matrix(:'a', :'b', false), private.t25_matrix(:'a', :'b', true), 'aal2 sin usuario: igual que antes');
select is(private.t25_matrix(:'a', :'b', false), :'nada', 'aal2 sin usuario: nada');

-- 9. Y por las políticas de verdad: gym_staff usa has_gym_role (dueño, o la fila propia) y gyms usa is_gym_staff.
select set_config('request.jwt.claims', :'dueno1', true);
select is((select count(*)::int from public.gym_staff where gym_id = :'a'), 5, 'RLS: el dueño en gracia ve a todo su equipo');
select is((select count(*)::int from public.gyms where id = :'b'), 0, 'RLS: y no ve el otro gimnasio');
select set_config('request.jwt.claims', :'rec1', true);
select is((select count(*)::int from public.gym_staff where gym_id = :'a'), 1, 'RLS: con la gracia vencida solo ve su propia fila en A');
select is((select array_agg(id) from public.gyms where id in (:'a', :'b')), array[:'b'::uuid],
  'RLS: y de los dos gimnasios solo ve B, donde sigue en gracia');
reset role;

-- 10. Lo que hace rápida la RLS: una sola consulta, sin llamar a otra función de private por fila.
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('has_gym_role', 'is_gym_staff')
      and p.prosrc !~ 'private\.' and p.prosrc like '%aal2%' and p.prosrc like '%14 days%'
      and p.prosrc like '%mfa_activations%' and p.prosecdef),
  2, 'has_gym_role e is_gym_staff llevan la regla de MFA incrustada y no anidan funciones');
select is((select count(*)::int from pg_policies where qual like '%staff_mfa_ok%' or with_check like '%staff_mfa_ok%'), 0,
  'ninguna política llama a staff_mfa_ok por fila');

-- 11. Índices.
select has_index('public', 'memberships', 'memberships_member_start', array['gym_member_id', 'start_date'],
  'memberships tiene índice por socio y fecha de inicio');
select has_index('public', 'audit_logs', 'audit_logs_time', 'audit_logs tiene índice por fecha sola');
select hasnt_index('public', 'gym_members', 'gym_members_gym_name', 'se fue el índice que nadie usaba');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosrc ~* 'lower\s*\(\s*(\w+\.)?display_name'),
  0, 'ninguna función busca por lower(display_name)');

select * from finish();
rollback;
