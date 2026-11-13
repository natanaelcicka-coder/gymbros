-- Alta del dueño con el nombre del gimnasio primero: /empezar sugiere el @usuario y avisa en vivo
-- si está libre, antes de crear la cuenta. Además se reservan los @ que chocan con rutas de la app.

-- 1. Los @ que son rutas fijas de la app (/panel/nuevo, /panel/@x/socios, /empezar…) no se pueden tomar:
--    un gimnasio con slug "nuevo" quedaría tapado por /panel/nuevo y su panel no abriría nunca.
--    El trigger gyms_check_slug corre solo en INSERT y UPDATE OF slug: un gimnasio que ya tenga uno
--    de estos @ lo conserva; solo no se puede tomar de nuevo.
create or replace function private.is_reserved_handle(p_slug text)
returns boolean language sql immutable set search_path = '' as $$
  select p_slug = any (array[
    'admin', 'administrador', 'gymbros', 'gym-bros', 'soporte', 'support', 'ayuda', 'api', 'app', 'www',
    'panel', 'login', 'signup', 'registro', 'legal', 'buscar', 'perfil', 'inicio', 'cuotas', 'avisos',
    'onboarding', 'seguridad', 'equipo', 'auth', 'staff', 'sistema', 'oficial', 'test', 'demo',
    -- Rutas de la raíz de la app (src/app) y de /auth, /legal, /seguridad, /equipo.
    'empezar', 'forgot-password', 'privacidad', 'terminos', 'callback', 'confirm', 'reset', 'mfa',
    'aceptar', 'internal', 'deliveries', 'sentry-tunnel', 'c', 'g', 'i', 'j',
    -- Secciones de /panel/[slug] (y /panel/nuevo).
    'nuevo', 'checkin', 'cobros', 'configuracion', 'en-riesgo', 'morosos', 'plan-gymbros', 'planes',
    'reportes', 'socios', 'solicitudes', 'sumar-socios', 'sedes'
  ]);
$$;

-- 2. Estado de un @ ya normalizado: null si está libre, o el código de por qué no.
--    Mismas reglas que gyms.slug (check), el trigger check_gym_slug y set_gym_handle.
create or replace function private.gym_handle_status(p_slug text)
returns text language sql stable set search_path = '' as $$
  select case
    when p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then 'FORMAT'
    when private.is_reserved_handle(p_slug) then 'RESERVED'
    when exists (select 1 from public.gyms g where g.slug = p_slug)
      or exists (select 1 from public.gym_slug_aliases a
                  where a.slug = p_slug and a.created_at > now() - interval '90 days') then 'TAKEN'
  end;
$$;

-- 3. ¿Está libre este @? Lo usa /empezar antes de que exista la cuenta, por eso también anon.
--    Devuelve solo libre/ocupado y el código: nunca de qué gimnasio es ni si está en el buscador.
-- atajo: sin tope por IP (anon no tiene uid y la base no ve la IP); son solo búsquedas por índice
--        (gyms.slug unique y la PK de gym_slug_aliases). Si se abusa, poner un tope por IP en la Server Action.
create or replace function public.check_gym_handle(p_slug text, p_city text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_slug    text;
  v_reason  text;
  v_base    text;
  v_city    text;
  v_suffix  text;
  v_cand    text;
  v_suggest text[] := '{}';
begin
  -- Entradas absurdas cortan acá: no se arma nada con ellas.
  if p_slug is null or char_length(p_slug) > 100 or char_length(coalesce(p_city, '')) > 60 then
    return jsonb_build_object('available', false, 'reason', 'FORMAT', 'suggestions', '[]'::jsonb);
  end if;

  v_slug := lower(btrim(ltrim(btrim(p_slug), '@')));
  v_reason := private.gym_handle_status(v_slug);
  if v_reason is null then
    return jsonb_build_object('available', true, 'reason', null, 'suggestions', '[]'::jsonb);
  end if;

  -- Sugerencias: el mismo @ con la ciudad, "-gym" o un número, y solo las que están libres.
  v_base := btrim(regexp_replace(translate(v_slug, 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', '-', 'g'), '-');
  v_city := btrim(regexp_replace(translate(lower(btrim(coalesce(p_city, ''))), 'áéíóúüñ', 'aeiouun'),
                                 '[^a-z0-9]+', '-', 'g'), '-');
  if v_base = '' then
    return jsonb_build_object('available', false, 'reason', v_reason, 'suggestions', '[]'::jsonb);
  end if;

  foreach v_suffix in array array[rtrim(left(v_city, 20), '-'), 'gym', '2', '3', '4', '5', '6'] loop
    exit when cardinality(v_suggest) >= 3;
    continue when v_suffix = '' or v_base like '%-' || v_suffix;
    -- Se recorta la base para que el resultado no pase de 40 caracteres.
    v_cand := rtrim(left(v_base, 39 - char_length(v_suffix)), '-') || '-' || v_suffix;
    if v_cand <> v_slug and not v_cand = any (v_suggest) and private.gym_handle_status(v_cand) is null then
      v_suggest := v_suggest || v_cand;
    end if;
  end loop;

  return jsonb_build_object('available', false, 'reason', v_reason, 'suggestions', to_jsonb(v_suggest));
end $$;

-- 4. apply_grants le saca todo a anon en cada migración: la lista de lo que anon sí puede ejecutar
--    vive acá, para que la próxima migración no le vuelva a cerrar check_gym_handle.
--    Copia de la versión de 20261116000001 con la rama de anon agregada al final.
create or replace procedure private.apply_grants()
language plpgsql set search_path = '' as $$
declare
  f record;
  v_has_anon boolean := exists (select 1 from pg_catalog.pg_roles where rolname = 'anon');
begin
  -- Tablas y vistas
  if v_has_anon then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  execute 'revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated';
  execute 'grant select on all tables in schema public to authenticated';
  execute 'grant all on all tables in schema public to service_role';

  -- Funciones
  for f in
    select p.oid::regprocedure as sig, n.nspname, p.proname
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if v_has_anon then
      execute format('revoke all on function %s from anon', f.sig);
    end if;

    if f.nspname = 'public' and f.proname like 'svc\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.nspname = 'private' and f.proname like 'job\_%' then
      execute format('revoke all on function %s from authenticated, service_role', f.sig);
    elsif f.nspname = 'private' and f.proname not in (
      'has_gym_role', 'is_gym_staff', 'is_linked_member', 'owns_gym_member',
      'can_view_avatar', 'is_platform_superadmin', 'try_uuid'
    ) then
      -- Si una política nueva usa otro helper de private, se suma a esta lista.
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;

    -- Lo único que anon (sin sesión) puede ejecutar. Cada nombre suma superficie pública: pensalo dos veces.
    if v_has_anon and f.nspname = 'public' and f.proname in ('check_gym_handle', 'preview_join_link', 'preview_member_invite') then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;
revoke all on procedure private.apply_grants() from public;

call private.apply_grants();
