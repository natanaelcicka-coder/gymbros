-- T21 · Ficha de un gimnasio para la Admin: estado, plan SaaS y uso.
-- Regla dura: ninguna función admin_* toca el dinero de los socios (AGENTS.md §2.7).

create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;

  select jsonb_build_object(
    'gym_id', g.id,
    'name', g.name,
    'slug', g.slug,
    'status', g.status,
    'timezone', g.timezone,
    'created_at', g.created_at,
    'plan_code', s.plan_code,
    'plan_name', p.name,
    'subscription_status', s.status,
    'trial_ends_on', s.trial_ends_on,
    'current_period_end', s.current_period_end,
    'price_override', s.price_override,
    'monthly_price', p.monthly_price,
    -- Uso: socios activos con membresía vigente y personas del equipo.
    'active_members', (
      select count(distinct m.id) from public.gym_members m
      join public.memberships ms on ms.gym_member_id = m.id and ms.status = 'active'
      where m.gym_id = g.id and m.status = 'active'
    ),
    'max_active_members', p.max_active_members,
    'staff_count', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active'),
    'branch_count', (select count(*) from public.gym_branches b where b.gym_id = g.id and b.active),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'period_start', i.period_start, 'period_end', i.period_end,
               'amount', i.amount, 'status', i.status, 'due_date', i.due_date) order by i.period_start desc)
      from (select * from public.saas_invoices si where si.gym_id = g.id order by si.period_start desc limit 12) i
    ), '[]'::jsonb)
  ) into v_result
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans p on p.code = s.plan_code
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

create or replace function public.admin_audit_search(
  p_query text, p_gym_id uuid, p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_query is not null and char_length(btrim(p_query)) not between 2 and 80 then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_limit is null or p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc), '[]'::jsonb) into v_result
  from (
    select a.id, a.action, a.gym_id, a.actor_user_id, a.actor_kind, a.target_type, a.target_id,
           a.reason, a.metadata, a.created_at
      from public.audit_logs a
     where (p_gym_id is null or a.gym_id = p_gym_id)
       and (p_query is null or a.action ilike '%' || btrim(p_query) || '%')
     order by a.created_at desc
     limit p_limit offset coalesce(p_offset, 0)
  ) t;

  return v_result;
end $$;

create or replace function public.admin_list_platform_staff()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at), '[]'::jsonb) into v_result
  from (
    select ps.user_id, ps.role, ps.active, ps.created_at,
           (select p.display_name from public.profiles p where p.user_id = ps.user_id) as display_name
      from public.platform_staff ps
  ) t;

  perform private.audit('admin.platform_staff_list', null, 'platform_staff', null, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

create or replace function public.admin_set_platform_staff(p_user_id uuid, p_role text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_user_id is null then perform private.fail('INVALID_INPUT', 'user_id'); end if;
  if p_role is null or p_role not in ('superadmin', 'support', 'finance', 'readonly') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  -- Nadie se saca a sí mismo el acceso: evita dejar la plataforma sin superadmin activo.
  if p_user_id = (select auth.uid()) and (not p_active or p_role <> 'superadmin') then
    perform private.fail('INVALID_INPUT', 'self');
  end if;

  insert into public.platform_staff (user_id, role, active)
  values (p_user_id, p_role, p_active)
  on conflict (user_id) do update set role = excluded.role, active = excluded.active;

  perform private.audit('admin.platform_staff_set', null, 'platform_staff', p_user_id, null,
                        jsonb_build_object('role', p_role, 'active', p_active), 'platform');
end $$;

call private.apply_grants();
