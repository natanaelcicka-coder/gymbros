-- Auditoría 13/11, hallazgo 21: el staff (incluido el entrenador) leía por select directo el teléfono y el
-- email cifrados de las fichas y de los pedidos de ingreso. Como el cifrado no está atado a la fila, un
-- cifrado copiado se podía pegar en otra ficha y pedir "ver completo" ahí, sin dejar rastro en la ficha real.
-- Desde acá el contacto completo sale solo por las RPC auditadas (reveal_member_contact, export_members) y
-- por el cliente secreto del servidor; el entrenador tampoco recibe pistas ni busca por teléfono (03 §5.3).
-- El índice del teléfono de las fichas también se cierra: la clave es una sola para todos los gimnasios y la
-- app le calcula índices a cualquier dueño (importación), así que con un gimnasio propio se comparaban afuera.

-- ---------------------------------------------------------------------------
-- 1. apply_grants: copia de la versión de 20261121000001 con el recorte por columna después del grant general.
--    Vive acá adentro porque cada migración termina llamándolo y volvería a abrir las columnas.
-- ---------------------------------------------------------------------------
create or replace procedure private.apply_grants()
language plpgsql set search_path = '' as $$
declare
  f record;
  t record;
  v_has_anon boolean := exists (select 1 from pg_catalog.pg_roles where rolname = 'anon');
begin
  -- Tablas y vistas
  if v_has_anon then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  execute 'revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated';
  execute 'grant select on all tables in schema public to authenticated';
  execute 'grant all on all tables in schema public to service_role';

  -- Contactos: authenticated lee todas las columnas menos las de esta lista (una columna nueva queda legible
  -- sola; si es sensible, sumala acá).
  for t in
    select a.attrelid::regclass as tbl, string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols
      from pg_catalog.pg_attribute a
     where a.attrelid in ('public.gym_members'::regclass, 'public.gym_join_requests'::regclass)
       and a.attnum > 0 and not a.attisdropped
       and a.attname not in ('phone_encrypted', 'email_encrypted', 'email_hmac')
       -- Las pistas y el índice del teléfono de la ficha tampoco: la política deja leer la tabla al entrenador.
       -- Los de los pedidos quedan, porque esa tabla solo la leen dueño, recepción y quien hizo el pedido.
       and not (a.attrelid = 'public.gym_members'::regclass and a.attname in ('phone_hint', 'email_hint', 'phone_hmac'))
     group by a.attrelid
  loop
    -- El revoke de tabla también borra los permisos por columna de la corrida anterior.
    execute format('revoke select on %s from authenticated', t.tbl);
    execute format('grant select (%s) on %s to authenticated', t.cols, t.tbl);
  end loop;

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

-- ---------------------------------------------------------------------------
-- 2. search_gym_members: copia de la versión de 20261124000001. Al entrenador no le llegan las pistas
--    (get_gym_member ya se las sacaba, P3-08) y no busca por teléfono: con los últimos 4 dígitos a la vista
--    y 1000 búsquedas por hora, probando números adivinaba el teléfono completo. Solicitudes ahora cruza
--    cada pedido con su ficha por acá (ya no lee phone_hmac de las fichas): ese cruce no gasta el tope.
-- ---------------------------------------------------------------------------
create or replace function public.search_gym_members(
  p_gym_id uuid, p_query text, p_phone_hmac text,
  p_status text default 'active', p_limit integer default 30, p_offset integer default 0,
  p_filter text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_number     integer;
  v_items      jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  -- El entrenador no ve contactos: buscar por teléfono le confirmaría de quién es un número. Va antes del
  -- tope para que su respuesta no cambie según el índice que mande.
  if p_phone_hmac is not null and v_is_trainer then perform private.fail('FORBIDDEN'); end if;
  -- El tope es contra la enumeración de socios por nombre o teléfono, no contra listar. El teléfono de un
  -- pedido pendiente lo puso quien pidió ingresar, no quien busca: Solicitudes lo cruza sin gastar el tope
  -- (con el QR recién pegado son cientos de pedidos y recepción se quedaba sin buscador).
  if nullif(btrim(p_query), '') is not null
     or (p_phone_hmac is not null and not exists (
           select 1 from public.gym_join_requests r
            where r.gym_id = p_gym_id and r.status = 'pending' and r.phone_hmac = p_phone_hmac)) then
    perform private.rate_limit('member_search:' || (select auth.uid()), 1000, 3600);
  end if;

  if p_status is null or p_status not in ('active', 'archived', 'all') then
    perform private.fail('INVALID_INPUT', 'status');
  end if;
  -- Un número de socio puede tener un solo dígito: el mínimo de 2 caracteres es para los nombres.
  if p_query is not null and btrim(p_query) ~ '^#?[0-9]{1,7}$' then
    v_number := ltrim(btrim(p_query), '#')::integer;
  elsif p_query is not null and char_length(btrim(p_query)) not between 2 and 60 then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_phone_hmac is not null and p_phone_hmac !~ '^[0-9a-f]{64}$' then
    perform private.fail('INVALID_INPUT', 'phone');
  end if;
  if p_limit is null or p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.fail('INVALID_INPUT', 'offset'); end if;
  if p_filter is not null and p_filter not in ('deuda', 'apto', 'green', 'yellow', 'red') then perform private.fail('INVALID_INPUT', 'filter'); end if;

  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  -- El entrenador no ve plata: tampoco puede filtrar por deuda.
  if p_filter = 'deuda' and v_is_trainer then perform private.fail('FORBIDDEN'); end if;
  v_today := private.gym_today(p_gym_id);

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.display_name), '[]'::jsonb) into v_items
  from (
    select m.id as gym_member_id,
           m.member_number,
           m.display_name,
           case when v_is_trainer then null else m.phone_hint end as phone_hint,
           case when v_is_trainer then null else m.email_hint end as email_hint,
           (m.user_id is not null) as linked,
           m.status,
           private.member_access_status(m.id) as access_status,
           exists (
             select 1 from public.medical_clearances c
              where c.gym_id = p_gym_id and c.gym_member_id = m.id and c.expires_on >= v_today
           ) as medical_valid,
           case when v_is_trainer then null else (
             select coalesce(sum(b.balance), 0)::numeric(12,2)
               from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id and b.status in ('open', 'partial')
           ) end as balance_due,
           (select max(k.created_at) from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = m.id) as last_checkin_at
      from public.gym_members m
     where m.gym_id = p_gym_id
       and (p_status = 'all' or m.status = p_status)
       and (p_query is null
            or m.member_number = v_number
            or (char_length(btrim(p_query)) >= 2 and m.display_name ilike '%' || btrim(p_query) || '%'))
       and (p_phone_hmac is null or m.phone_hmac = p_phone_hmac)
       and (p_filter is distinct from 'deuda' or exists (
             select 1 from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id
                and b.status in ('open', 'partial') and b.balance > 0))
       -- "Apto": sin apto vigente; el dueño además ve los que vencen en 30 días (es dato de salud).
       and (p_filter is distinct from 'apto' or not exists (
             select 1 from public.medical_clearances c
              where c.gym_id = p_gym_id and c.gym_member_id = m.id
                and c.expires_on >= case when v_is_owner then v_today + 31 else v_today end))
       -- Semáforo: el mismo cálculo que la columna access_status, para que la pastilla y el ícono coincidan.
       -- atajo: calcula el semáforo socio por socio; si un gimnasio pasa de unos miles de socios, guardarlo en una columna.
       and (p_filter is null or p_filter not in ('green', 'yellow', 'red')
            or private.member_access_status(m.id) = p_filter)
     order by m.display_name
     limit p_limit offset p_offset
  ) t;

  -- Auditoría sin el texto buscado (AGENTS.md §2.6).
  perform private.audit('member.search', p_gym_id, 'gym', null, null,
                        jsonb_build_object('status', p_status, 'has_query', p_query is not null, 'filter', p_filter));
  return v_items;
end $$;

call private.apply_grants();
