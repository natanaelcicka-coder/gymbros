-- T43 · Planes SaaS: límites, precio y funciones que define el dueño de producto.
create or replace function public.admin_update_saas_plan(
  p_code text, p_max_active_members integer, p_max_staff integer, p_max_branches integer,
  p_monthly_price numeric, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_code is null or not exists (select 1 from public.saas_plans where code = p_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;
  if p_max_active_members is not null and p_max_active_members < 1 then perform private.fail('INVALID_INPUT', 'members'); end if;
  if p_max_staff is not null and p_max_staff < 1 then perform private.fail('INVALID_INPUT', 'staff'); end if;
  if p_max_branches is not null and p_max_branches < 1 then perform private.fail('INVALID_INPUT', 'branches'); end if;
  if p_monthly_price is null or p_monthly_price < 0 or p_monthly_price > 100000000 then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  update public.saas_plans
     set max_active_members = p_max_active_members,
         max_staff = p_max_staff,
         max_branches = p_max_branches,
         monthly_price = p_monthly_price
   where code = p_code;

  perform private.audit('admin.saas_plan', null, 'saas_plan', null, btrim(p_reason),
                        jsonb_build_object('code', p_code, 'max_active_members', p_max_active_members,
                                           'max_staff', p_max_staff, 'max_branches', p_max_branches,
                                           'monthly_price', p_monthly_price), 'platform');
end $$;

create or replace function public.admin_set_plan_feature(
  p_plan_code text, p_feature text, p_enabled boolean, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_feature is null or p_feature not in (
    'members', 'memberships', 'payments_registry', 'checkin_qr', 'medical_clearance',
    'reports', 'csv_export', 'member_import', 'weekly_summary', 'multi_branch'
  ) then
    perform private.fail('INVALID_INPUT', 'feature');
  end if;
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;
  if not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  insert into public.saas_plan_features (plan_code, feature, enabled)
  values (p_plan_code, p_feature, p_enabled)
  on conflict (plan_code, feature) do update set enabled = excluded.enabled;

  perform private.audit('admin.saas_feature', null, 'saas_plan', null, btrim(p_reason),
                        jsonb_build_object('plan', p_plan_code, 'feature', p_feature, 'enabled', p_enabled), 'platform');
end $$;

call private.apply_grants();
