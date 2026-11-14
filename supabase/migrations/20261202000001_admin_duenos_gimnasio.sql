-- La Admin ve quién es el dueño (y el resto del equipo) de cada gimnasio: nombre, email y lo que hace falta para
-- darle soporte. Pedido del dueño de GymBrOS el 14/11/2026: en Gimnasios no se veía ni el nombre ni el email.
-- Solo datos de la cuenta de la persona: nada de plata del gimnasio (AGENTS.md §2.7). El teléfono, solo los
-- últimos 4 dígitos (está cifrado y se descifra en el servidor de la app, no acá).

-- 1. Equipo de un gimnasio, para la ficha. Cada lectura queda auditada.
create or replace function public.admin_gym_staff(p_gym_id uuid)
-- Sin "stable": PostgREST corre las stable en una transacción de solo lectura y la auditoría no podría escribir.
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;
  if not exists (select 1 from public.gyms g where g.id = p_gym_id) then perform private.fail('NOT_FOUND'); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', st.user_id,
           'role', st.role,
           'display_name', p.display_name,
           'email', u.email,
           'email_confirmed', u.email_confirmed_at is not null,
           'joined_at', st.created_at,
           'last_sign_in_at', u.last_sign_in_at,
           'has_mfa', exists (select 1 from auth.mfa_factors f where f.user_id = st.user_id and f.status = 'verified'),
           'phone_hint', c.value_hint,
           'phone_verified', c.verified_at is not null
         ) order by case st.role when 'owner' then 0 when 'reception' then 1 else 2 end, st.created_at), '[]'::jsonb)
    into v_result
    from public.gym_staff st
    join auth.users u on u.id = st.user_id
    left join public.profiles p on p.user_id = st.user_id
    left join public.user_contacts c on c.user_id = st.user_id and c.kind = 'phone'
   where st.gym_id = p_gym_id and st.status = 'active';

  perform private.audit('admin.gym_staff', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- 2. Lista de gimnasios con el dueño (el más antiguo, si hay varios). La búsqueda sigue siendo por nombre o
-- @usuario del gimnasio: va en la URL (?q=), así que no se busca por el email ni el nombre del dueño
-- (AGENTS.md §2.6). Cambia lo que devuelve: hay que borrarla y crearla de nuevo. Copia de 20261130000001.
drop function if exists public.admin_list_gyms(text, integer, integer);
create function public.admin_list_gyms(p_search text default null::text, p_limit integer default 50, p_offset integer default 0)
returns table(gym_id uuid, name text, slug text, status text, plan_code text, saas_status text, active_members integer,
              max_active_members integer, created_at timestamp with time zone, owner_name text, owner_email text,
              owner_count integer)
language plpgsql security definer set search_path = '' as $$
declare
  -- "@" adelante se ignora (la Admin muestra el @usuario así); % y _ se buscan como texto, no como patrón.
  v_term text := ltrim(btrim(coalesce(p_search, '')), '@');
  v_like text := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if char_length(coalesce(p_search, '')) > 120 then perform private.fail('INVALID_INPUT', 'search'); end if;
  perform private.audit('admin.list_gyms', null, 'gym', null, null, '{}'::jsonb, 'platform');
  return query
  select g.id, g.name, g.slug, g.status, s.plan_code, s.status,
         private.gym_active_member_count(g.id), sp.max_active_members, g.created_at,
         o.display_name, o.email::text, o.owners
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans sp on sp.code = private.gym_plan_code(g.id)
  left join lateral (
    select p.display_name, u.email,
           (select count(*)::integer from public.gym_staff x
             where x.gym_id = g.id and x.status = 'active' and x.role = 'owner') as owners
      from public.gym_staff st
      join auth.users u on u.id = st.user_id
      left join public.profiles p on p.user_id = st.user_id
     where st.gym_id = g.id and st.status = 'active' and st.role = 'owner'
     order by st.created_at
     limit 1
  ) o on true
  where v_term = '' or g.name ilike v_like or g.slug ilike v_like
  order by g.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

call private.apply_grants();
