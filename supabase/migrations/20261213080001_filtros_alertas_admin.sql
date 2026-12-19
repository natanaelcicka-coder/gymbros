-- Mantiene la lista de 20261209040006 y aplica los criterios de admin_overview antes de paginar.
drop function public.admin_list_gyms(text, integer, integer);
create function public.admin_list_gyms(p_search text default null, p_limit integer default 50, p_offset integer default 0,
                                       p_alert text default null)
returns table(gym_id uuid, name text, slug text, status text, plan_code text, saas_status text, active_members integer,
              max_active_members integer, created_at timestamp with time zone, owner_name text, owner_email text,
              owner_count integer, chain_id uuid, chain_name text)
language plpgsql security definer set search_path = '' as $$
declare
  -- "@" adelante se ignora (la Admin muestra el @usuario así); % y _ se buscan como texto, no como patrón.
  v_term text := ltrim(btrim(coalesce(p_search, '')), '@');
  v_like text := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if char_length(coalesce(p_search, '')) > 120 then perform private.fail('INVALID_INPUT', 'search'); end if;
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0
     or (p_alert is not null and p_alert not in ('at_limit', 'read_only', 'inactive')) then
    perform private.fail('INVALID_INPUT');
  end if;
  perform private.audit('admin.list_gyms', null, 'gym', null, null, '{}'::jsonb, 'platform');
  return query
  select g.id, g.name, g.slug, g.status, s.plan_code,
         -- Nada pasa la suscripción a past_due: "con deuda" se calcula acá, con una factura abierta o parcial vencida.
         case when s.status = 'active' and exists (
                select 1 from public.saas_invoice_balances b
                 where b.gym_id = g.id and b.status in ('open', 'partial')
                   and b.due_date < (now() at time zone g.timezone)::date)
              then 'past_due' else s.status end,
         private.gym_active_member_count(g.id), sp.max_active_members, g.created_at,
         o.display_name, o.email::text, o.owners, ch.id, ch.name
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans sp on sp.code = private.gym_plan_code(g.id)
  left join public.chain_gyms cg on cg.gym_id = g.id
  left join public.chains ch on ch.id = cg.chain_id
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
  where (v_term = '' or g.name ilike v_like or g.slug ilike v_like)
    and case p_alert
          when 'at_limit' then sp.max_active_members is not null and g.status <> 'closed'
            and private.gym_active_member_count(g.id) >= ceil(sp.max_active_members * 0.9)
          when 'read_only' then s.over_limit_since is not null and private.gym_write_block(g.id) = 'over_limit'
          when 'inactive' then g.status = 'active' and not exists (
            select 1 from public.checkins k where k.gym_id = g.id and k.created_at > now() - interval '7 days')
          else true
        end
  order by g.created_at desc, g.id
  limit p_limit offset p_offset;
end $$;

call private.apply_grants();
